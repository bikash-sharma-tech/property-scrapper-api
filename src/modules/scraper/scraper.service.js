import { City } from "../../models/City.js";
import { Organization } from "../../models/Organization.js";
import { PropertyCategory } from "../../models/PropertyCategory.js";
import { PropertyType } from "../../models/PropertyType.js";
import { Source } from "../../models/Source.js";
import { State } from "../../models/State.js";
import { HttpError } from "../../utils/httpError.js";
import { assertUserCanStartJob, recordUsage } from "../../utils/usage.js";
import { propertyService } from "../properties/property.service.js";
import { ScraperSession } from "./scraper.model.js";
import { normalizerService } from "../../services/normalizer.service.js";
import { playwrightBrowserService } from "../../services/playwright-browser.service.js";
import { universalExtractorService } from "../../services/universal-extractor.service.js";

const STOP_ERROR_CODE = "SESSION_STOPPED";
const MAX_RESULT_PAGES_PER_COMBO = 8;

const normalizeText = (value = "") => `${value}`.replace(/\s+/g, " ").trim();
const unique = (values = []) => [...new Set(values.filter(Boolean))];

class ScraperService {
  createStopError() {
    const error = new Error("Scraper session stopped by user.");
    error.code = STOP_ERROR_CODE;
    return error;
  }

  assertRuntimeActive(sessionId) {
    playwrightBrowserService.assertActive(sessionId);
  }

  buildKeyword(city, propertyType, propertyCategory) {
    return normalizeText(
      [city?.cityName, propertyType?.propertyTypeName, propertyCategory?.categoryName].filter(Boolean).join(" ")
    );
  }

  inferCategoryNameFromType(propertyTypeName = "") {
    const value = normalizeText(propertyTypeName).toLowerCase();

    if (value.includes("pg") || value.includes("hostel")) {
      return "PG / Hostel";
    }
    if (
      value.includes("commercial office") ||
      value.includes("commercial shop") ||
      value.includes("warehouse")
    ) {
      return "Commercial";
    }
    if (value.includes("industrial")) {
      return "Industrial";
    }
    if (value.includes("agricultural") || value.includes("farm house")) {
      return "Agricultural";
    }

    return "Residential";
  }

  resolveCategoryForType(propertyType, propertyCategories = []) {
    const preferredName = this.inferCategoryNameFromType(propertyType?.propertyTypeName || "");
    return (
      propertyCategories.find(
        (entry) =>
          normalizeText(entry.categoryName).toLowerCase() === normalizeText(preferredName).toLowerCase()
      ) ||
      propertyCategories[0] ||
      null
    );
  }

  buildSearchCombos(cities, propertyTypes, propertyCategories) {
    const combos = [];
    for (const city of cities) {
      for (const propertyType of propertyTypes) {
        combos.push({
          city,
          propertyType,
          propertyCategory: this.resolveCategoryForType(propertyType, propertyCategories)
        });
      }
    }
    return combos;
  }

  async appendProgressEvent(sessionId, stage, message) {
    await ScraperSession.updateOne(
      { _id: sessionId },
      {
        $set: {
          currentStage: stage,
          stageMessage: message
        },
        $push: {
          progressEvents: {
            $each: [{ stage, message, createdAt: new Date() }],
            $slice: -30
          }
        }
      }
    );
  }

  async updateSession(sessionId, payload) {
    await ScraperSession.updateOne({ _id: sessionId }, { $set: payload });
  }

  async updateProgressSnapshot(sessionId, payload, stage, message) {
    await this.updateSession(sessionId, payload);
    await this.appendProgressEvent(sessionId, stage, message);
  }

  async validateStartPayload(user, payload) {
    const organizationId = user.organizationId || payload.organizationId || null;
    const selectedCategoryIds = payload.propertyCategoryIds || [];
    const [organization, _planCheck, state, cities, propertyTypes, propertyCategories, sources] = await Promise.all([
      organizationId ? Organization.findById(organizationId).lean() : Promise.resolve(null),
      assertUserCanStartJob(user),
      State.findById(payload.stateId).lean(),
      City.find({ _id: { $in: payload.cityIds }, status: "active" }).lean(),
      PropertyType.find({ _id: { $in: payload.propertyTypeIds }, status: "active" }).lean(),
      PropertyCategory.find({
        status: "active",
        $or: [{ isDefault: true }, { organizationId }],
        ...(selectedCategoryIds.length ? { _id: { $in: selectedCategoryIds } } : {})
      }).lean(),
      Source.find({
        _id: { $in: payload.sourceIds },
        status: "active",
        ...(user.role === "super_admin" ? {} : { organizationId })
      }).lean()
    ]);

    if (!organizationId) {
      throw new HttpError(400, "Organization is required to start scraping.");
    }

    if (!organization || organization.status !== "active") {
      throw new HttpError(403, "Organization is inactive.");
    }

    if (!state) {
      throw new HttpError(400, "Selected state was not found.");
    }

    if (cities.length !== payload.cityIds.length) {
      throw new HttpError(400, "One or more selected cities are invalid.");
    }

    if (propertyTypes.length !== payload.propertyTypeIds.length) {
      throw new HttpError(400, "One or more selected property types are invalid.");
    }

    if (selectedCategoryIds.length && propertyCategories.length !== selectedCategoryIds.length) {
      throw new HttpError(400, "One or more selected property categories are invalid.");
    }

    if (sources.length !== payload.sourceIds.length) {
      throw new HttpError(400, "One or more selected sources are invalid or inactive.");
    }

    const resolvedPropertyCategories = selectedCategoryIds.length
      ? propertyCategories
      : unique(
          propertyTypes
            .map((entry) => this.resolveCategoryForType(entry, propertyCategories))
            .filter(Boolean)
        );

    if (!resolvedPropertyCategories.length) {
      throw new HttpError(
        400,
        "No active property categories were available to internally classify the selected property types."
      );
    }

    return {
      organization,
      state,
      cities,
      propertyTypes,
      propertyCategories: resolvedPropertyCategories,
      sources
    };
  }

  async startSession(user, payload) {
    const validated = await this.validateStartPayload(user, payload);
    const session = await ScraperSession.create({
      organizationId: validated.organization._id,
      startedBy: user._id,
      stateId: payload.stateId,
      cityIds: payload.cityIds,
      propertyTypeIds: payload.propertyTypeIds,
      propertyCategoryIds: validated.propertyCategories.map((entry) => entry._id),
      sourceIds: payload.sourceIds,
      totalSources: payload.sourceIds.length,
      totalCities: payload.cityIds.length,
      status: "PENDING",
      sourceResults: validated.sources.map((source) => ({
        sourceId: source._id,
        sourceName: source.sourceName,
        status: "PENDING",
        totalKeywords: validated.cities.length * validated.propertyTypes.length
      }))
    });

    await recordUsage(
      { organizationId: validated.organization._id, userId: user._id },
      { jobsUsed: 1 }
    );

    void this.runSession(session._id.toString());
    return session;
  }

  async loadSessionDependencies(session) {
    const [state, cities, propertyTypes, propertyCategories, sources] = await Promise.all([
      State.findById(session.stateId).lean(),
      City.find({ _id: { $in: session.cityIds } }).lean(),
      PropertyType.find({ _id: { $in: session.propertyTypeIds } }).lean(),
      PropertyCategory.find({ _id: { $in: session.propertyCategoryIds } }).lean(),
      Source.find({ _id: { $in: session.sourceIds } }).lean()
    ]);

    return {
      state,
      cities,
      propertyTypes,
      propertyCategories,
      sources
    };
  }

  calculateProgress(completedSteps, totalSteps) {
    if (!totalSteps) {
      return 0;
    }

    return Math.max(1, Math.min(99, Math.round((completedSteps / totalSteps) * 100)));
  }

  async openDetailInSameBrowser(runtime, detailUrl) {
    const detailPage = await runtime.context.newPage();
    try {
      return await universalExtractorService.extractDetailPage(detailPage, detailUrl);
    } finally {
      await detailPage.close().catch(() => {});
    }
  }

  getComparableHost(value = "") {
    try {
      return new URL(value).hostname.replace(/^www\./i, "").toLowerCase();
    } catch {
      return "";
    }
  }

  isSupportLikeUrl(value = "") {
    const haystack = decodeURIComponent(normalizeText(value)).toLowerCase();
    return /support|help|contact|ticket|knowledge-base|faq|freshdesk|urldefense|privacy|terms|login|signup|news|blog/.test(
      haystack
    );
  }

  isGarbageListingText(value = "") {
    return /contact support|help center|submit a ticket|knowledge base|reference id|skip to main content|how can we help you/i.test(
      normalizeText(value)
    );
  }

  canVisitDetailUrl(detailUrl, sourceRootUrl) {
    if (!detailUrl || this.isSupportLikeUrl(detailUrl)) {
      return false;
    }

    const detailHost = this.getComparableHost(detailUrl);
    const sourceHost = this.getComparableHost(sourceRootUrl);
    return Boolean(detailHost && sourceHost && detailHost === sourceHost);
  }

  buildListingFallbackDetail(listing, currentUrl) {
    return {
      title: listing.title || "",
      rawText: normalizeText(
        [listing.title, listing.priceText, listing.areaText, listing.locationText, listing.shortDescription].join(" ")
      ),
      keyValuePairs: {},
      imageUrls: listing.imageUrls || [],
      amenities: [],
      description: listing.shortDescription || "",
      priceText: listing.priceText || "",
      areaText: listing.areaText || "",
      sourceUrl: listing.detailUrl || currentUrl
    };
  }

  isPromisingListingCard(listing, { source, city, propertyType }) {
    const mergedText = normalizeText(
      [listing.title, listing.priceText, listing.areaText, listing.locationText, listing.shortDescription].join(" ")
    );

    if (!listing?.title || this.isGarbageListingText(mergedText)) {
      return false;
    }

    if (this.isSupportLikeUrl(listing.detailUrl || "")) {
      return false;
    }

    const hasSourceDetail = this.canVisitDetailUrl(listing.detailUrl || "", source.rootUrl);
    const hasStrongSignals =
      Boolean(normalizerService.parsePrice(listing.priceText || mergedText).value) ||
      Boolean(normalizerService.parseArea(listing.areaText || mergedText).value) ||
      Boolean(normalizerService.detectBHK(mergedText)) ||
      Boolean((listing.imageUrls || []).length);

    const hasTypeMatch = normalizeText(mergedText)
      .toLowerCase()
      .includes(normalizeText(propertyType.propertyTypeName).toLowerCase());
    const hasCityMatch = normalizeText(mergedText)
      .toLowerCase()
      .includes(normalizeText(city.cityName).toLowerCase());

    return hasSourceDetail || (hasStrongSignals && (hasTypeMatch || hasCityMatch));
  }

  isValidPropertyPayload(payload, { source, city }) {
    const mergedText = normalizeText(
      [
        payload.title,
        payload.priceText,
        payload.area,
        payload.location,
        payload.locality,
        payload.description,
        payload.rawText
      ].join(" ")
    );

    if (!payload.title || this.isGarbageListingText(mergedText)) {
      return false;
    }

    const isSyntheticListingUrl = /#listing-/i.test(payload.sourceUrl || "");
    if (this.isSupportLikeUrl(payload.sourceUrl || "")) {
      return false;
    }

    if (!isSyntheticListingUrl && !this.canVisitDetailUrl(payload.sourceUrl || source.rootUrl, source.rootUrl)) {
      return false;
    }

    if (
      !payload.price &&
      !payload.areaValue &&
      !payload.bedrooms &&
      !payload.bathrooms &&
      !(payload.images || []).length
    ) {
      return false;
    }

    const localityText = normalizeText(`${payload.locality} ${payload.location}`).toLowerCase();
    if (!localityText || localityText.includes("skip to main content") || localityText.includes("help center")) {
      return false;
    }

    if (!localityText.includes(normalizeText(city.cityName).toLowerCase()) && !payload.areaValue && !payload.price) {
      return false;
    }

    return true;
  }

  buildPropertyPayload({
    session,
    source,
    state,
    city,
    propertyType,
    propertyCategory,
    listing,
    detail
  }) {
    const mergedText = normalizeText(
      [
        listing.title,
        listing.priceText,
        listing.areaText,
        listing.locationText,
        listing.shortDescription,
        detail.description,
        detail.rawText
      ].join(" ")
    );

    const parsedPrice = normalizerService.parsePrice(
      detail.priceText || listing.priceText || mergedText
    );
    const parsedArea = normalizerService.parseArea(
      detail.areaText || listing.areaText || mergedText
    );
    const bedrooms = normalizerService.detectBHK(mergedText);
    const detectedPropertyType =
      normalizerService.detectPropertyType(mergedText, [propertyType]) || propertyType.propertyTypeName;
    const detectedCategory =
      normalizerService.detectCategory(mergedText, [propertyCategory]) || propertyCategory.categoryName;
    const listingType = normalizerService.detectListingType(
      `${source.rootUrl} ${detail.sourceUrl} ${mergedText}`
    );
    const locality = normalizerService.extractLocality(
      detail.keyValuePairs.Locality || listing.locationText || detail.rawText,
      city.cityName
    );

    const normalizedData = {
      parsedPrice,
      parsedArea,
      bedrooms,
      detectedPropertyType,
      detectedCategory,
      listingType,
      locality,
      cityName: city.cityName,
      stateName: state.stateName,
      sourceName: source.sourceName
    };

    const propertyHash = normalizerService.buildPropertyHash({
      title: listing.title || detail.title,
      locality,
      price: parsedPrice.value,
      areaValue: parsedArea.value,
      areaUnit: parsedArea.unit,
      bedrooms,
      listingType,
      detectedPropertyType,
      detectedCategory
    });
    const resolvedSourceUrl = detail.sourceUrl || listing.detailUrl || source.rootUrl;
    const canonicalSourceUrl = this.canVisitDetailUrl(resolvedSourceUrl, source.rootUrl)
      ? resolvedSourceUrl
      : `${source.rootUrl.replace(/#.*$/, "")}#listing-${propertyHash.slice(0, 16)}`;

    return {
      organizationId: session.organizationId,
      sessionId: session._id,
      sourceId: source._id,
      stateId: state._id,
      cityId: city._id,
      propertyTypeId: propertyType._id,
      propertyCategoryId: propertyCategory._id,
      title: listing.title || detail.title || "Untitled Listing",
      price: parsedPrice.value,
      priceText: detail.priceText || listing.priceText || "",
      location: listing.locationText || locality || city.cityName,
      locality,
      address: detail.keyValuePairs.Address || listing.locationText || "",
      area: parsedArea.text,
      areaValue: parsedArea.value,
      areaUnit: parsedArea.unit,
      bedrooms,
      bathrooms:
        Number(detail.keyValuePairs.Bathroom || detail.keyValuePairs.Bathrooms || 0) || 0,
      balconies:
        Number(detail.keyValuePairs.Balcony || detail.keyValuePairs.Balconies || 0) || 0,
      furnishing: detail.keyValuePairs.Furnishing || "",
      ownership: detail.keyValuePairs.Ownership || "",
      facing: detail.keyValuePairs.Facing || "",
      floor: detail.keyValuePairs.Floor || "",
      sellerName: detail.keyValuePairs.PostedBy || detail.keyValuePairs.Seller || "",
      sellerType: detail.keyValuePairs.PostedAs || "",
      listingType,
      shortDescription: listing.shortDescription || "",
      description: detail.description || listing.shortDescription || "",
      amenities: unique(detail.amenities || []),
      images: unique([...(listing.imageUrls || []), ...(detail.imageUrls || [])]),
      sourceName: source.sourceName,
      sourceRootUrl: source.rootUrl,
      sourceUrl: canonicalSourceUrl,
      rawText: detail.rawText || "",
      rawData: {
        listing,
        detail,
        canonicalSourceUrl
      },
      normalizedData,
      propertyHash,
      scrapedAt: new Date()
    };
  }

  async markSourceResult(sessionId, sourceResults, sourceId, updates) {
    const nextResults = sourceResults.map((result) =>
      result.sourceId?.toString() === sourceId.toString()
        ? { ...result, ...updates }
        : result
    );

    await this.updateSession(sessionId, { sourceResults: nextResults });
    return nextResults;
  }

  async runSession(sessionId) {
    let runtime = null;
    const metrics = {
      totalFound: 0,
      totalInserted: 0,
      totalDuplicate: 0,
      totalFailed: 0
    };

    try {
      const session = await ScraperSession.findById(sessionId).lean();
      if (!session) {
        return;
      }
      if (session.stopRequested || session.status === "STOPPED") {
        throw this.createStopError();
      }

      const { state, cities, propertyTypes, propertyCategories, sources } =
        await this.loadSessionDependencies(session);

      if (!state || !cities.length || !propertyTypes.length || !propertyCategories.length || !sources.length) {
        throw new Error("Scraper session dependencies are incomplete.");
      }

      await this.updateProgressSnapshot(
        sessionId,
        {
          status: "RUNNING",
          startedAt: new Date(),
          progressPercentage: 1,
          errorMessage: "",
          stopRequested: false
        },
        "LAUNCHING",
        "Launching visible Chromium browser."
      );

      this.assertRuntimeActive(sessionId);
      runtime = await playwrightBrowserService.launch(sessionId);
      this.assertRuntimeActive(sessionId);
      const combos = this.buildSearchCombos(cities, propertyTypes, propertyCategories);
      const totalSteps = Math.max(1, combos.length * sources.length);
      let completedSteps = 0;
      let sourceResults = session.sourceResults || [];
      const seenUrls = new Set();

      for (const source of sources) {
        this.assertRuntimeActive(sessionId);

        sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
          status: "RUNNING",
          currentUrl: source.rootUrl
        });

        let sourceBlocked = false;
        let sourceBlockedReason = "";

        for (const combo of combos) {
          this.assertRuntimeActive(sessionId);

          const keyword = this.buildKeyword(combo.city, combo.propertyType, combo.propertyCategory);
          await this.updateProgressSnapshot(
            sessionId,
            {
              currentSource: source.sourceName,
              currentUrl: source.rootUrl
            },
            "VISITING_SOURCE",
            `Opening ${source.sourceName} for ${keyword}.`
          );

          const response = await runtime.page.goto(source.rootUrl, {
            waitUntil: "domcontentloaded",
            timeout: 45000
          });
          await runtime.page.waitForTimeout(1500);

          const blockedOnLanding = await universalExtractorService.detectBlockedPage(
            runtime.page,
            response?.status()
          );
          if (blockedOnLanding.blocked) {
            sourceBlocked = true;
            sourceBlockedReason = blockedOnLanding.reason;
            sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
              status: "BLOCKED",
              blockedReason: blockedOnLanding.reason,
              lastError: blockedOnLanding.reason
            });
            await this.appendProgressEvent(
              sessionId,
              "BLOCKED",
              `${source.sourceName} blocked on landing page: ${blockedOnLanding.reason}`
            );
            break;
          }

          await universalExtractorService.performSearch(runtime.page, keyword);
          await runtime.page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {});
          await runtime.page.waitForTimeout(2000);

          const blockedAfterSearch = await universalExtractorService.detectBlockedPage(runtime.page);
          if (blockedAfterSearch.blocked) {
            sourceBlocked = true;
            sourceBlockedReason = blockedAfterSearch.reason;
            sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
              status: "BLOCKED",
              blockedReason: blockedAfterSearch.reason,
              lastError: blockedAfterSearch.reason,
              currentUrl: runtime.page.url()
            });
            await this.appendProgressEvent(
              sessionId,
              "BLOCKED",
              `${source.sourceName} blocked after search: ${blockedAfterSearch.reason}`
            );
            break;
          }

          let resultPageNumber = 1;
          const visitedResultPages = new Set();

          while (resultPageNumber <= MAX_RESULT_PAGES_PER_COMBO) {
            this.assertRuntimeActive(sessionId);

            if (visitedResultPages.has(runtime.page.url())) {
              break;
            }
            visitedResultPages.add(runtime.page.url());

            await this.updateProgressSnapshot(
              sessionId,
              {
                currentSource: source.sourceName,
                currentUrl: runtime.page.url()
              },
              "EXTRACTING_LISTINGS",
              `Scanning ${source.sourceName} page ${resultPageNumber} for ${keyword}.`
            );

            const listingCards = await universalExtractorService.extractListingCards(runtime.page, {
              cityName: combo.city.cityName,
              sourceRootUrl: source.rootUrl
            });
            const validListingCards = listingCards.filter((listing) =>
              this.isPromisingListingCard(listing, {
                source,
                city: combo.city,
                propertyType: combo.propertyType
              })
            );

            metrics.totalFound += validListingCards.length;

            sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
              currentUrl: runtime.page.url(),
              visitedPages:
                (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.visitedPages || 0) + 1,
              processedKeywords:
                (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.processedKeywords || 0) +
                Number(resultPageNumber === 1),
              recordsFound:
                (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.recordsFound || 0) +
                validListingCards.length
            });

            for (let listingIndex = 0; listingIndex < validListingCards.length; listingIndex += 1) {
              this.assertRuntimeActive(sessionId);
              const listing = validListingCards[listingIndex];
              const sourceUrlKey = listing.detailUrl || `${source.rootUrl}|${listing.title}|${listing.priceText}`;
              if (seenUrls.has(sourceUrlKey)) {
                continue;
              }
              seenUrls.add(sourceUrlKey);

              await this.updateProgressSnapshot(
                sessionId,
                {
                  currentSource: source.sourceName,
                  currentUrl: listing.detailUrl || runtime.page.url()
                },
                "OPENING_LISTING",
                `Opening property ${listingIndex + 1}/${validListingCards.length} on page ${resultPageNumber}: ${listing.title}`
              );

              let detail = this.buildListingFallbackDetail(listing, runtime.page.url());

              if (this.canVisitDetailUrl(listing.detailUrl, source.rootUrl)) {
                try {
                  detail = await this.openDetailInSameBrowser(runtime, listing.detailUrl);
                } catch (error) {
                  if (error.code === "BLOCKED_PAGE") {
                    await this.appendProgressEvent(
                      sessionId,
                      "BLOCKED_DETAIL",
                      `${source.sourceName} detail page blocked for ${listing.detailUrl}: ${error.message}`
                    );
                  } else {
                    metrics.totalFailed += 1;
                    sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
                      failedCount:
                        (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.failedCount || 0) + 1,
                      lastError: error.message
                    });
                  }
                }
              }

              try {
                const propertyPayload = this.buildPropertyPayload({
                  session,
                  source,
                  state,
                  city: combo.city,
                  propertyType: combo.propertyType,
                  propertyCategory: combo.propertyCategory,
                  listing,
                  detail
                });

                if (!this.isValidPropertyPayload(propertyPayload, { source, city: combo.city })) {
                  continue;
                }

                const saveResult = await propertyService.saveScrapedProperty(propertyPayload);

                if (saveResult.action === "inserted") {
                  metrics.totalInserted += 1;
                } else if (saveResult.action === "duplicate") {
                  metrics.totalDuplicate += 1;
                }

                sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
                  insertedCount:
                    (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.insertedCount || 0) +
                    Number(saveResult.action === "inserted"),
                  updatedCount:
                    (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.updatedCount || 0) +
                    Number(saveResult.action === "updated"),
                  duplicateCount:
                    (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.duplicateCount || 0) +
                    Number(saveResult.action === "duplicate")
                });
              } catch (error) {
                metrics.totalFailed += 1;
                sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
                  failedCount:
                    (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.failedCount || 0) + 1,
                  failedPages:
                    (sourceResults.find((result) => result.sourceId?.toString() === source._id.toString())?.failedPages || 0) + 1,
                  lastError: error.message
                });
              }

              await this.updateSession(sessionId, {
                totalFound: metrics.totalFound,
                totalPropertiesFound: metrics.totalFound,
                totalInserted: metrics.totalInserted,
                totalDuplicate: metrics.totalDuplicate,
                totalFailed: metrics.totalFailed,
                currentSource: source.sourceName,
                currentUrl: detail.sourceUrl || listing.detailUrl || runtime.page.url()
              });
            }

            const nextPage = await universalExtractorService.goToNextPage(runtime.page, visitedResultPages);
            if (!nextPage.moved) {
              break;
            }

            resultPageNumber += 1;
            await this.updateProgressSnapshot(
              sessionId,
              {
                currentSource: source.sourceName,
                currentUrl: nextPage.url
              },
              "PAGINATING",
              `Moving to page ${resultPageNumber} for ${keyword}.`
            );
          }

          completedSteps += 1;
          await this.updateSession(sessionId, {
            progressPercentage: this.calculateProgress(completedSteps, totalSteps),
            totalFound: metrics.totalFound,
            totalPropertiesFound: metrics.totalFound,
            totalInserted: metrics.totalInserted,
            totalDuplicate: metrics.totalDuplicate,
            totalFailed: metrics.totalFailed
          });
        }

        if (!sourceBlocked) {
          sourceResults = await this.markSourceResult(sessionId, sourceResults, source._id, {
            status: "COMPLETED",
            blockedReason: "",
            lastError: ""
          });
        } else if (sourceBlockedReason) {
          await this.updateSession(sessionId, {
            errorMessage: sourceBlockedReason
          });
        }
      }

      await this.updateProgressSnapshot(
        sessionId,
        {
          status: "COMPLETED",
          completedAt: new Date(),
          progressPercentage: 100,
          totalFound: metrics.totalFound,
          totalPropertiesFound: metrics.totalFound,
          totalInserted: metrics.totalInserted,
          totalDuplicate: metrics.totalDuplicate,
          totalFailed: metrics.totalFailed
        },
        "COMPLETED",
        `Scraping finished. Inserted ${metrics.totalInserted}, duplicates ${metrics.totalDuplicate}, failed ${metrics.totalFailed}.`
      );

      await recordUsage(
        { organizationId: session.organizationId, userId: session.startedBy },
        { recordsCollected: metrics.totalInserted }
      );
    } catch (error) {
      const status = error.code === STOP_ERROR_CODE ? "STOPPED" : "FAILED";
      await this.updateProgressSnapshot(
        sessionId,
        {
          status,
          completedAt: new Date(),
          progressPercentage: 100,
          errorMessage: error.message
        },
        status,
        error.message
      );
    } finally {
      await playwrightBrowserService.cleanup(sessionId);
    }
  }

  async listSessions(user, query = {}) {
    const { page = 1, pageSize = 100, skip = 0, sort = { createdAt: -1 }, filter = {} } = query;
    const baseFilter = user.role === "super_admin" ? filter : { ...filter, organizationId: user.organizationId };

    const [records, total] = await Promise.all([
      ScraperSession.find(baseFilter)
        .populate("stateId", "stateName")
        .populate("cityIds", "cityName")
        .populate("propertyTypeIds", "propertyTypeName")
        .populate("propertyCategoryIds", "categoryName")
        .populate("sourceIds", "sourceName")
        .populate("startedBy", "name email")
        .sort(sort)
        .skip(skip)
        .limit(pageSize)
        .lean(),
      ScraperSession.countDocuments(baseFilter)
    ]);

    return {
      records,
      total,
      page,
      pageSize
    };
  }

  async getSessionById(user, sessionId) {
    const session = await ScraperSession.findOne({
      _id: sessionId,
      ...(user.role === "super_admin" ? {} : { organizationId: user.organizationId })
    })
      .populate("stateId", "stateName")
      .populate("cityIds", "cityName")
      .populate("propertyTypeIds", "propertyTypeName")
      .populate("propertyCategoryIds", "categoryName")
      .populate("sourceIds", "sourceName")
      .populate("startedBy", "name email")
      .lean();

    if (!session) {
      throw new HttpError(404, "Scraper session not found.");
    }

    return session;
  }

  async getSessionProgress(user, sessionId) {
    return this.getSessionById(user, sessionId);
  }

  async stopSession(user, sessionId) {
    const session = await ScraperSession.findOne({
      _id: sessionId,
      ...(user.role === "super_admin" ? {} : { organizationId: user.organizationId })
    });

    if (!session) {
      throw new HttpError(404, "Scraper session not found.");
    }

    if (!["PENDING", "RUNNING"].includes(session.status)) {
      throw new HttpError(409, "Only pending or running sessions can be stopped.");
    }

    await this.updateProgressSnapshot(
      sessionId,
      {
        status: "STOPPED",
        stopRequested: true,
        completedAt: new Date(),
        errorMessage: "Scraper session stopped by user."
      },
      "STOPPED",
      "Scraper session stopped by user."
    );

    await playwrightBrowserService.stop(sessionId);
    return (await ScraperSession.findById(sessionId).lean()) || session.toObject();
  }

  async restartSession(user, sessionId) {
    const session = await ScraperSession.findOne({
      _id: sessionId,
      ...(user.role === "super_admin" ? {} : { organizationId: user.organizationId })
    }).lean();

    if (!session) {
      throw new HttpError(404, "Scraper session not found.");
    }

    if (["PENDING", "RUNNING"].includes(session.status)) {
      throw new HttpError(409, "Active scraper jobs cannot be restarted. Stop the running job first.");
    }

    return this.startSession(user, {
      organizationId: session.organizationId?.toString?.() || session.organizationId,
      stateId: session.stateId?.toString?.() || session.stateId,
      cityIds: (session.cityIds || []).map((item) => item?.toString?.() || item),
      propertyTypeIds: (session.propertyTypeIds || []).map((item) => item?.toString?.() || item),
      propertyCategoryIds: (session.propertyCategoryIds || []).map((item) => item?.toString?.() || item),
      sourceIds: (session.sourceIds || []).map((item) => item?.toString?.() || item)
    });
  }
}

export const scraperService = new ScraperService();
