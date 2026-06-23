import { City } from "../models/City.js";
import { Property } from "../models/Property.js";
import { PropertyCategory } from "../models/PropertyCategory.js";
import { PropertyType } from "../models/PropertyType.js";
import { ScraperJob } from "../models/ScraperJob.js";
import { Source } from "../models/Source.js";
import { State } from "../models/State.js";
import { generateScrapeImprovementSuggestions } from "../services/aiScraperAdvisor.js";
import { scrapeSourceListings } from "../services/scraperEngine.js";
import { recordUsage } from "../utils/usage.js";

const jobControls = new Map();

const createJobControl = (jobId) => {
  const control = {
    stopped: false,
    controllers: new Set(),
    aborters: new Set(),
    remoteRuns: new Set()
  };

  jobControls.set(jobId, control);
  return control;
};

const clearJobControl = (jobId) => {
  jobControls.delete(jobId);
};

const ensureActive = (control) => {
  if (control.stopped) {
    const error = new Error("Scraper job stopped by user.");
    error.code = "JOB_STOPPED";
    throw error;
  }
};

const updateJob = (jobId, payload) => ScraperJob.updateOne({ _id: jobId }, { $set: payload });

const appendJobEvent = async (jobId, stage, message) => {
  await ScraperJob.updateOne(
    { _id: jobId },
    {
      $set: {
        currentStage: stage,
        stageMessage: message
      },
      $push: {
        progressEvents: {
          $each: [{ stage, message, createdAt: new Date() }],
          $slice: -20
        }
      }
    }
  );
};

const buildFallbackSuggestions = ({ sourceName, rootUrl, sourceErrors, totalInserted }) => {
  const suggestions = [];

  if (!/^https?:\/\//i.test(rootUrl || "")) {
    suggestions.push("Use a full HTTPS listing URL instead of a domain fragment.");
  }
  if (sourceErrors.some((message) => /404|403|401/i.test(message))) {
    suggestions.push("Use a public search-results page URL that opens without login or anti-bot blocks.");
  }
  if (sourceErrors.some((message) => /timeout|abort/i.test(message))) {
    suggestions.push("Try a narrower city or property-type URL so the source loads faster.");
  }
  if (!totalInserted) {
    suggestions.push(`Use a real listing/search URL from ${sourceName} with visible property cards, price, title, and location.`);
  }
  suggestions.push("Preferred links are search-result pages filtered by city and property type, not homepages.");

  return [...new Set(suggestions)].slice(0, 4);
};

export const startJobProcessor = (job) => {
  const jobId = job._id.toString();
  const control = createJobControl(jobId);

  void (async () => {
    try {
      await updateJob(job._id, {
        status: "RUNNING",
        startedAt: new Date().toISOString(),
        progressPercentage: 5,
        errorMessage: "",
        currentStage: "PREPARING",
        stageMessage: "Preparing master data and active sources.",
        retryCount: 0,
        sourceResults: [],
        progressEvents: [],
        improvementSuggestions: []
      });
      await appendJobEvent(job._id, "PREPARING", "Preparing master data and source configuration.");

      const [state, cities, propertyTypes, propertyCategories, sources] = await Promise.all([
        State.findById(job.stateId).lean(),
        City.find({ _id: { $in: job.cityIds } }).lean(),
        PropertyType.find({ _id: { $in: job.propertyTypeIds } }).lean(),
        PropertyCategory.find({
          status: "active",
          $or: [{ isDefault: true }, { organizationId: job.organizationId }]
        }).lean(),
        Source.find({ _id: { $in: job.sourceIds } }).lean()
      ]);

      ensureActive(control);

      if (!state) {
        throw new Error("Selected state was not found.");
      }

      let allRecords = [];
      let totalFailed = 0;
      const sourceErrors = [];
      const recoveryHints = [];

      for (let index = 0; index < sources.length; index += 1) {
        const source = sources[index];
        ensureActive(control);

        await updateJob(job._id, {
          progressPercentage: Math.min(85, 10 + Math.round((index / Math.max(sources.length, 1)) * 70)),
          currentStage: "VISITING_SOURCE",
          stageMessage: `Processing ${source.sourceName} (${index + 1}/${sources.length})`
        });
        await appendJobEvent(job._id, "VISITING_SOURCE", `Processing ${source.sourceName} (${index + 1}/${sources.length}).`);

        try {
          const result = await scrapeSourceListings({
            job,
            source,
            state,
            cities,
            propertyTypes,
            propertyCategories,
            jobControl: control,
            onProgress: async (processed, total) => {
              const sourceShare = total ? processed / total : 1;
              const overall = Math.min(
                90,
                10 + Math.round(((index + sourceShare) / Math.max(sources.length, 1)) * 75)
              );

              await updateJob(job._id, {
                progressPercentage: overall,
                totalPropertiesFound: allRecords.length,
                stageMessage: `Visited ${processed}/${total} listing pages for ${source.sourceName}.`
              });
            },
            onStage: async (stage, message) => {
              await appendJobEvent(job._id, stage, message);
            }
          });

          allRecords = allRecords.concat(result.records);
          totalFailed += result.totalFailed;
          if (result.recoveryGuidance?.length) {
            recoveryHints.push(...result.recoveryGuidance);
          }
          if (!result.records.length && result.sourceLevelErrors?.length) {
            sourceErrors.push(...result.sourceLevelErrors.map((entry) => `${source.sourceName}: ${entry}`));
          }
          await ScraperJob.updateOne(
            { _id: job._id },
            {
              $inc: { retryCount: result.retryCount || 0 },
              $push: {
                sourceResults: {
                  sourceId: source._id,
                  sourceName: source.sourceName,
                  visitedPages: result.visitedPages || 0,
                  recordsFound: result.records.length,
                  failedPages: result.totalFailed,
                  lastError: ""
                }
              }
            }
          );
          await appendJobEvent(
            job._id,
            "SOURCE_COMPLETED",
            `${source.sourceName} finished with ${result.records.length} valid records.`
          );
        } catch (error) {
          if (error.code === "JOB_STOPPED") {
            throw error;
          }

          totalFailed += 1;
          sourceErrors.push(`${source.sourceName}: ${error.message}`);
          await ScraperJob.updateOne(
            { _id: job._id },
            {
              $push: {
                sourceResults: {
                  sourceId: source._id,
                  sourceName: source.sourceName,
                  visitedPages: 0,
                  recordsFound: 0,
                  failedPages: 1,
                  lastError: error.message
                }
              }
            }
          );
          await appendJobEvent(job._id, "SOURCE_FAILED", `${source.sourceName} failed: ${error.message}`);
        }
      }

      ensureActive(control);

      if (!allRecords.length) {
        const improvementSuggestions =
          (await generateScrapeImprovementSuggestions({
            sourceErrors,
            recoveryHints,
            totalFailed,
            state: state.stateName,
            sources: sources.map((entry) => ({ sourceName: entry.sourceName, rootUrl: entry.rootUrl }))
          })) ||
          [];
        const fallbackSuggestions = buildFallbackSuggestions({
          sourceName: sources[0]?.sourceName || "the source",
          rootUrl: sources[0]?.rootUrl || "",
          sourceErrors,
          totalInserted: 0
        });
        await updateJob(job._id, {
          status: "FAILED",
          progressPercentage: 100,
          completedAt: new Date().toISOString(),
          totalPropertiesFound: 0,
          totalInserted: 0,
          totalDuplicate: 0,
          totalFailed,
          currentStage: "FAILED",
          stageMessage: sourceErrors[0] || "No listing data extracted.",
          improvementSuggestions: improvementSuggestions.length
            ? [...new Set([...improvementSuggestions, ...recoveryHints])].slice(0, 4)
            : [...new Set([...recoveryHints, ...fallbackSuggestions])].slice(0, 4),
          errorMessage:
            sourceErrors.join(" | ") ||
            "No real listing data could be extracted from the configured source URLs. Use a real listing/search results URL or add a source-specific scraper adapter."
        });
        await appendJobEvent(job._id, "FAILED", "No valid property records were extracted.");
        return;
      }

      const existing = await Property.find({
        organizationId: job.organizationId,
        propertyHash: { $in: allRecords.map((item) => item.propertyHash) }
      })
        .select("propertyHash")
        .lean();
      const existingHashes = new Set(existing.map((item) => item.propertyHash));

      const recordsToInsert = allRecords.map((record) => {
        const isDuplicate = existingHashes.has(record.propertyHash);
        return {
          ...record,
          isDuplicate,
          duplicateStatus: isDuplicate ? "DUPLICATE" : "UNIQUE"
        };
      });

      ensureActive(control);
      let insertErrors = [];
      try {
        await Property.insertMany(recordsToInsert, { ordered: false });
      } catch (error) {
        insertErrors = error?.writeErrors || [];
        const nonDuplicateWriteError = insertErrors.find((entry) => entry.code !== 11000);
        if (nonDuplicateWriteError) {
          throw error;
        }
      }

      const duplicateWriteCount = insertErrors.filter((entry) => entry.code === 11000).length;
      const totalDuplicate = recordsToInsert.filter((item) => item.isDuplicate).length + duplicateWriteCount;
      const totalInserted = Math.max(0, recordsToInsert.length - totalDuplicate);

      ensureActive(control);
      await updateJob(job._id, {
        status: "COMPLETED",
        progressPercentage: 100,
        completedAt: new Date().toISOString(),
        totalPropertiesFound: recordsToInsert.length,
        totalInserted,
        totalDuplicate,
        totalFailed,
        currentStage: "COMPLETED",
        stageMessage: `Completed with ${totalInserted} new properties and ${totalDuplicate} duplicates.`,
        improvementSuggestions: totalFailed
          ? [...new Set([
              ...recoveryHints,
              ...buildFallbackSuggestions({
                sourceName: sources[0]?.sourceName || "the source",
                rootUrl: sources[0]?.rootUrl || "",
                sourceErrors,
                totalInserted
              })
            ])].slice(0, 4)
          : [],
        errorMessage: sourceErrors.join(" | ")
      });
      await appendJobEvent(
        job._id,
        "COMPLETED",
        `Scrape finished. Inserted ${totalInserted}, duplicate ${totalDuplicate}, failed ${totalFailed}.`
      );

      await recordUsage(
        { organizationId: job.organizationId, userId: job.startedBy },
        {
          jobsUsed: 1,
          recordsCollected: totalInserted
        }
      );
    } catch (error) {
      const status = error.code === "JOB_STOPPED" ? "STOPPED" : "FAILED";
      await updateJob(job._id, {
        status,
        progressPercentage: 100,
        completedAt: new Date().toISOString(),
        currentStage: status,
        stageMessage: error.message,
        errorMessage: error.message
      });
      await appendJobEvent(job._id, status, error.message);
    } finally {
      clearJobControl(jobId);
    }
  })();
};

export const stopJobProcessor = (jobId) => {
  const control = jobControls.get(jobId);
  if (!control) {
    return;
  }

  control.stopped = true;
  control.controllers.forEach((controller) => controller.abort());
  control.controllers.clear();
  control.aborters.forEach((aborter) => {
    void aborter();
  });
  control.aborters.clear();
  clearJobControl(jobId);
};
