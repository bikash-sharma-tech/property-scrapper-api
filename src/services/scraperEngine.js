import { load } from "cheerio";
import dayjs from "dayjs";
import { enhancePropertyRecord, generateFetchRecoveryPlan, generateSourceSearchUrls } from "./aiScraperAdvisor.js";
import { env } from "../config/env.js";
import { createPropertyHash } from "../utils/hash.js";
import { detectSourceAdapter } from "../utils/sourceConfig.js";

const DEFAULT_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-IN,en;q=0.9",
  "cache-control": "no-cache",
  pragma: "no-cache",
  "upgrade-insecure-requests": "1"
};

const LISTING_KEYWORDS = [
  "property",
  "listing",
  "apartment",
  "flat",
  "villa",
  "office",
  "shop",
  "warehouse",
  "hostel",
  "pg",
  "rent",
  "sale",
  "buy"
];

const TITLE_SELECTORS = [
  "[data-testid*='title']",
  "[class*='title']",
  "[class*='heading']",
  "[class*='name']",
  "h1",
  "h2",
  "h3",
  "a[title]",
  "[itemprop='name']"
];

const PRICE_SELECTORS = [
  "[data-testid*='price']",
  "[class*='price']",
  "[class*='cost']",
  "[class*='rent']",
  "[itemprop='price']"
];

const LOCATION_SELECTORS = [
  "[data-testid*='location']",
  "[class*='location']",
  "[class*='locality']",
  "[class*='address']",
  "[class*='suburb']",
  "[itemprop='address']"
];

const DESCRIPTION_SELECTORS = [
  "[data-testid*='description']",
  "[class*='description']",
  "[class*='summary']",
  "[itemprop='description']",
  "p"
];

const SELLER_SELECTORS = [
  "[class*='seller']",
  "[class*='owner']",
  "[class*='agent']",
  "[class*='broker']",
  "[class*='advertiser']",
  "[class*='posted']"
];

const AREA_SELECTORS = [
  "[class*='area']",
  "[class*='size']",
  "[class*='sqft']",
  "[class*='built']",
  "[class*='carpet']"
];

const STRUCTURED_DATA_TOKENS = [
  "__NEXT_DATA__",
  "__INITIAL_STATE__",
  "__PRELOADED_STATE__",
  "__NUXT__",
  "INITIAL_STATE",
  "PRELOADED_STATE"
];

const PROPERTY_TYPE_HINTS = {
  "Flat / Apartment": ["apartment", "flat", "condo", "condominium", "2 bhk", "3 bhk", "1 bhk", "bhk"],
  "Independent House": ["independent house", "house", "independent floor", "builder floor", "single family", "single-family", "townhouse", "townhome"],
  Villa: ["villa", "bungalow"],
  "Plot / Land": ["plot", "land", "site", "residential land"],
  "Commercial Office": ["office", "workspace", "business park", "coworking"],
  "Commercial Shop": ["shop", "showroom", "retail", "storefront"],
  Warehouse: ["warehouse", "godown", "storage"],
  "PG / Hostel": ["pg", "hostel", "paying guest", "coliving", "co-living"],
  "Farm House": ["farm house", "farmhouse"],
  "Agricultural Land": ["agricultural", "farmland", "farm land"],
  "Industrial Property": ["industrial", "factory", "plant", "manufacturing", "shed"]
};

const APIFY_BASE_URL = "https://api.apify.com/v2";
const ZILLOW_EXTRACTION_METHOD = "PAGINATION_WITH_ZOOM_IN";
const ZILLOW_TERMINAL_RUN_STATUSES = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

const GENERIC_TITLE_PATTERNS = [
  /^request images?$/i,
  /^property type$/i,
  /^property types$/i,
  /^flats?$/i,
  /^houses?$/i,
  /^plots?$/i,
  /^villas?$/i,
  /^builder floors?$/i,
  /^commercial properties$/i,
  /^buy$/i,
  /^rent$/i,
  /^posted by$/i,
  /^sort by$/i,
  /^filters?$/i,
  /^real estate in .*\| housing\.com$/i,
  /^search india real estate and properties - housing\.com$/i,
  /^housing news$/i
];

const URL_BLOCKLIST_PATTERNS = [
  /\/news(\/|$)/i,
  /\/author\//i,
  /\/authors?\//i,
  /#.+$/i,
  /\/blog(\/|$)/i,
  /\/help(\/|$)/i,
  /\/about(\/|$)/i,
  /\/contact(\/|$)/i
];

const normalizeWhitespace = (value = "") => `${value}`.replace(/\s+/g, " ").trim();
const lower = (value = "") => normalizeWhitespace(value).toLowerCase();
const unique = (values) => [...new Set(values.filter(Boolean))];
const slugify = (value = "") =>
  lower(value)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const toAbsoluteUrl = (href, baseUrl) => {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return null;
  }
};

const decodeHtml = (value = "") =>
  normalizeWhitespace(
    `${value}`
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
  );

const stripTags = (html = "") =>
  decodeHtml(
    `${html}`
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  );

const scoreKeywordHits = (text, keywords) =>
  keywords.reduce((total, keyword) => total + (lower(text).includes(lower(keyword)) ? 1 : 0), 0);

const PRICE_PREFIX_PATTERN = /(?:₹|rs\.?|inr)/i;
const PRICE_UNIT_PATTERN = /(?:crore|cr|lakh|lac|lakhs|lacs|thousand|k|million)/i;

const parsePriceValue = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const text = normalizeWhitespace(value);
  if (!text) {
    return 0;
  }

  const priceMatch =
    text.match(/(?:₹|rs\.?|inr)\s*([\d,.]+)\s*(crore|cr|lakh|lac|lakhs|lacs|thousand|k|million)?/i) ||
    text.match(/([\d,.]+)\s*(crore|cr|lakh|lac|lakhs|lacs|thousand|k|million)\b/i) ||
    text.match(/([\d,]{5,})/);

  if (!priceMatch) {
    return 0;
  }

  const rawValue = Number(`${priceMatch[1]}`.replace(/,/g, ""));
  if (!Number.isFinite(rawValue)) {
    return 0;
  }

  const unit = lower(priceMatch[2] || "");
  if (unit.includes("crore") || unit === "cr") {
    return Math.round(rawValue * 10000000);
  }
  if (unit.includes("lakh") || unit.includes("lac")) {
    return Math.round(rawValue * 100000);
  }
  if (unit === "k" || unit.includes("thousand")) {
    return Math.round(rawValue * 1000);
  }
  if (unit.includes("million")) {
    return Math.round(rawValue * 1000000);
  }

  return Math.round(rawValue);
};

const extractPriceText = (text = "") =>
  normalizeWhitespace(
    text.match(/(?:₹|rs\.?|inr)\s*[\d,.]+(?:\s*(?:crore|cr|lakh|lac|lakhs|lacs|thousand|k|million))?/i)?.[0] ||
      text.match(/[\d,.]+\s*(?:crore|cr|lakh|lac|lakhs|lacs|thousand|k|million)/i)?.[0] ||
      ""
  );

const parseArea = (text = "") => {
  const match = text.match(
    /(\d[\d,\.]*)\s*(sq\.?\s*ft|sqft|square feet|sq yd|sqyard|square yard|sq m|sqm|acre|acres)/i
  );

  if (!match) {
    return { area: "", areaValue: 0, areaUnit: "" };
  }

  return {
    area: normalizeWhitespace(match[0]),
    areaValue: Number(match[1].replace(/,/g, "")) || 0,
    areaUnit: lower(match[2]).replace(/\./g, "")
  };
};

const parseBedroomCount = (text = "") => {
  const match = text.match(/(\d+)\s*(bhk|bed|bedroom)/i);
  return match ? Number(match[1]) : 0;
};

const parseBathroomCount = (text = "") => {
  const match = text.match(/(\d+)\s*(bath|bathroom)/i);
  return match ? Number(match[1]) : 0;
};

const inferSellerType = (text = "") => {
  const haystack = lower(text);
  if (haystack.includes("owner")) {
    return "OWNER";
  }
  if (haystack.includes("broker") || haystack.includes("agent")) {
    return "BROKER";
  }
  if (haystack.includes("builder") || haystack.includes("developer")) {
    return "BUILDER";
  }
  return "";
};

const getSourceOrigin = (rootUrl) => {
  try {
    const url = new URL(rootUrl);
    return {
      origin: url.origin,
      host: lower(url.hostname.replace(/^www\./, "")),
      pathname: url.pathname
    };
  } catch {
    return {
      origin: rootUrl,
      host: "",
      pathname: "/"
    };
  }
};

const isRootLikeUrl = (rootUrl) => {
  try {
    const url = new URL(rootUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    return !segments.length;
  } catch {
    return true;
  }
};

const buildMagicBricksUrls = (origin, cities, propertyTypes) => {
  const urls = [];

  cities.slice(0, 3).forEach((city) => {
    const cityName = city.cityName;
    const citySlug = slugify(cityName);
    urls.push(`${origin}/property-for-sale/residential-real-estate?cityName=${encodeURIComponent(cityName)}`);
    urls.push(`${origin}/property-for-rent/residential-real-estate?cityName=${encodeURIComponent(cityName)}`);
    urls.push(`${origin}/property-for-sale-in-${citySlug}`);
    urls.push(`${origin}/property-for-rent-in-${citySlug}`);

    if (propertyTypes.some((entry) => lower(entry.propertyTypeName).includes("pg") || lower(entry.propertyTypeName).includes("hostel"))) {
      urls.push(`${origin}/pg-in-${citySlug}`);
    }
  });

  return urls;
};

const buildHousingUrls = (origin, cities, propertyTypes) => {
  const urls = [];

  cities.slice(0, 3).forEach((city) => {
    const citySlug = slugify(city.cityName);
    urls.push(`${origin}/in/buy/${citySlug}`);
    urls.push(`${origin}/in/rent/${citySlug}`);
    urls.push(`${origin}/in/buy/searches/${citySlug}`);
    urls.push(`${origin}/in/rent/searches/${citySlug}`);

    if (propertyTypes.some((entry) => lower(entry.propertyTypeName).includes("pg") || lower(entry.propertyTypeName).includes("hostel"))) {
      urls.push(`${origin}/pg/india?city=${encodeURIComponent(city.cityName)}`);
    }
  });

  return urls;
};

const build99AcresUrls = (origin, cities) => {
  const urls = [];

  cities.slice(0, 3).forEach((city) => {
    const citySlug = slugify(city.cityName);
    urls.push(`${origin}/property-in-${citySlug}-ffid`);
    urls.push(`${origin}/search/property/buy/${citySlug}`);
    urls.push(`${origin}/search/property/rent/${citySlug}`);
  });

  return urls;
};

const buildDeterministicSearchUrls = (source, cities, propertyTypes) => {
  const { origin, host } = getSourceOrigin(source.rootUrl);

  if (host.includes("magicbricks")) {
    return buildMagicBricksUrls(origin, cities, propertyTypes);
  }

  if (host.includes("housing")) {
    return buildHousingUrls(origin, cities, propertyTypes);
  }

  if (host.includes("99acres")) {
    return build99AcresUrls(origin, cities);
  }

  return [];
};

const isSameHost = (baseUrl, candidateUrl) => {
  try {
    return new URL(baseUrl).hostname.replace(/^www\./, "") === new URL(candidateUrl).hostname.replace(/^www\./, "");
  } catch {
    return false;
  }
};

const urlHasRelevantCity = (candidateUrl, cities = []) => {
  if (!cities.length) {
    return true;
  }

  const haystack = lower(decodeURIComponent(candidateUrl));
  return cities.some((entry) => {
    const cityName = lower(entry.cityName);
    const citySlug = slugify(entry.cityName);
    return haystack.includes(cityName) || haystack.includes(citySlug);
  });
};

const isLikelySearchUrl = (candidateUrl = "") => {
  const haystack = lower(candidateUrl);
  return [
    "property",
    "search",
    "buy",
    "sale",
    "rent",
    "flat",
    "apartment",
    "office",
    "shop",
    "villa",
    "pg",
    "hostel"
  ].some((token) => haystack.includes(token));
};

const isBlockedPropertyUrl = (candidateUrl = "") => URL_BLOCKLIST_PATTERNS.some((pattern) => pattern.test(candidateUrl));

const isLikelyListingOrDetailUrl = (candidateUrl = "") => {
  if (!candidateUrl || isBlockedPropertyUrl(candidateUrl)) {
    return false;
  }

  const haystack = lower(candidateUrl);
  if (haystack.includes("housing.com")) {
    return /\/(buy|rent|pg|commercial)\//i.test(candidateUrl);
  }
  if (haystack.includes("magicbricks.com")) {
    return /property|real-estate|pg|commercial/i.test(candidateUrl);
  }
  if (haystack.includes("99acres.com")) {
    return /property|search|residential|commercial/i.test(candidateUrl);
  }

  return /property|rent|sale|buy|flat|apartment|villa|office|shop|warehouse|hostel|pg/i.test(haystack);
};

const isLikelyDetailPageUrl = (candidateUrl = "") =>
  /\/\d{6,}[-/]/.test(candidateUrl) || /propertydetails|property-details/i.test(candidateUrl);

const filterEntryPoints = (urls, source, cities) =>
  unique(urls).filter(
    (entry) =>
      /^https?:\/\//i.test(entry) &&
      isSameHost(source.rootUrl, entry) &&
      !isBlockedPropertyUrl(entry) &&
      isLikelySearchUrl(entry) &&
      urlHasRelevantCity(entry, cities)
  );

const buildSearchEntryPoints = async (source, cities, propertyTypes) => {
  const deterministic = buildDeterministicSearchUrls(source, cities, propertyTypes);
  const aiGenerated = await generateSourceSearchUrls({
    sourceName: source.sourceName,
    rootUrl: source.rootUrl,
    cities: cities.map((entry) => entry.cityName),
    propertyTypes: propertyTypes.map((entry) => entry.propertyTypeName)
  });

  const filteredAi = filterEntryPoints(aiGenerated, source, cities);
  const entryPoints = isRootLikeUrl(source.rootUrl)
    ? [...deterministic, ...filteredAi, source.rootUrl]
    : [source.rootUrl, ...deterministic, ...filteredAi];

  return unique(entryPoints).slice(0, 12);
};

const extractStatusCodeFromMessage = (message = "") => {
  const match = `${message}`.match(/status\s+(\d{3})/i);
  return match ? Number(match[1]) : 0;
};

const shouldAttemptAiRecovery = ({ errorMessage = "", statusCode = 0, hadCandidates = false }) => {
  if (hadCandidates) {
    return false;
  }

  return (
    !statusCode ||
    [400, 401, 403, 404, 406, 408, 410, 429, 500, 502, 503, 504].includes(statusCode) ||
    /timeout|abort|blocked|captcha|forbidden|no listing|no valid property/i.test(errorMessage)
  );
};

const buildAiRecoveryEntryPoints = async ({
  source,
  state,
  cities,
  propertyTypes,
  failingUrl,
  errorMessage,
  statusCode
}) => {
  const recovery = await generateFetchRecoveryPlan({
    sourceName: source.sourceName,
    rootUrl: source.rootUrl,
    failingUrl,
    errorMessage,
    statusCode,
    state: state?.stateName || "",
    cities: cities.map((entry) => entry.cityName),
    propertyTypes: propertyTypes.map((entry) => entry.propertyTypeName)
  });

  return {
    guidance: recovery?.guidance || [],
    suspectedIssue: recovery?.suspectedIssue || "",
    urls: filterEntryPoints(recovery?.urls || [], source, cities)
  };
};

const shouldSkipDetailFollowups = (source, rawCandidates) => {
  const { host } = getSourceOrigin(source.rootUrl);

  if (host.includes("housing")) {
    return true;
  }

  return false;
};

const parseMeta = (html, attribute, name) => {
  const pattern = new RegExp(
    `<meta[^>]*${attribute}=["']${name}["'][^>]*content=["']([^"']+)["'][^>]*>`,
    "i"
  );
  const reversePattern = new RegExp(
    `<meta[^>]*content=["']([^"']+)["'][^>]*${attribute}=["']${name}["'][^>]*>`,
    "i"
  );
  return decodeHtml(pattern.exec(html)?.[1] || reversePattern.exec(html)?.[1] || "");
};

const extractJsonLd = (html = "") => {
  const scripts = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const records = [];

  for (const match of scripts) {
    const payload = normalizeWhitespace(match[1]).replace(/^\uFEFF/, "").replace(/<!--|-->/g, "");

    try {
      records.push(JSON.parse(payload));
    } catch {
      // Ignore invalid JSON-LD blocks.
    }
  }

  return records;
};

const flattenJsonLd = (node, bucket = []) => {
  if (!node) {
    return bucket;
  }

  if (Array.isArray(node)) {
    node.forEach((item) => flattenJsonLd(item, bucket));
    return bucket;
  }

  if (typeof node !== "object") {
    return bucket;
  }

  bucket.push(node);
  ["@graph", "itemListElement", "mainEntity", "item", "offers"].forEach((key) => {
    if (node[key]) {
      flattenJsonLd(node[key], bucket);
    }
  });

  return bucket;
};

const collectPrimitiveStrings = (value, bucket = []) => {
  if (!value) {
    return bucket;
  }

  if (typeof value === "string") {
    bucket.push(value);
    return bucket;
  }

  if (Array.isArray(value)) {
    value.forEach((entry) => collectPrimitiveStrings(entry, bucket));
    return bucket;
  }

  if (typeof value === "object") {
    Object.values(value).forEach((entry) => collectPrimitiveStrings(entry, bucket));
  }

  return bucket;
};

const collectValuesByKeys = (node, keys, bucket = [], depth = 0) => {
  if (!node || depth > 6) {
    return bucket;
  }

  if (Array.isArray(node)) {
    node.forEach((item) => collectValuesByKeys(item, keys, bucket, depth + 1));
    return bucket;
  }

  if (typeof node !== "object") {
    return bucket;
  }

  Object.entries(node).forEach(([key, value]) => {
    if (keys.includes(lower(key))) {
      bucket.push(value);
    }
    collectValuesByKeys(value, keys, bucket, depth + 1);
  });

  return bucket;
};

const getFirstStringByKeys = (node, keys) =>
  unique(collectValuesByKeys(node, keys).flatMap((value) => collectPrimitiveStrings(value))).find(Boolean) || "";

const getAllUrlsByKeys = (node, keys, baseUrl) =>
  unique(
    collectValuesByKeys(node, keys)
      .flatMap((value) => collectPrimitiveStrings(value))
      .map((value) => toAbsoluteUrl(value, baseUrl))
      .filter(Boolean)
  );

const buildKeywordList = ({ cities, propertyTypes, propertyCategories }) =>
  unique([
    ...LISTING_KEYWORDS,
    ...cities.map((city) => lower(city.cityName)),
    ...propertyTypes.map((type) => lower(type.propertyTypeName)),
      ...propertyCategories.map((category) => lower(category.categoryName))
    ]);

const looksGenericTitle = (title = "") => {
  const normalized = normalizeWhitespace(title);
  if (!normalized) {
    return true;
  }

  return GENERIC_TITLE_PATTERNS.some((pattern) => pattern.test(normalized));
};

const inferHintedTypeName = (text = "") =>
  Object.entries(PROPERTY_TYPE_HINTS).find(([, hints]) =>
    hints.some((hint) => lower(text).includes(lower(hint)))
  )?.[0] || "";

const hasStrongListingSignals = (candidate = {}) => {
  const mergedText = normalizeWhitespace(
    [candidate.title, candidate.description, candidate.priceText, candidate.areaText, candidate.locality].join(" ")
  );

  return Boolean(
    candidate.price > 0 ||
      parseArea(candidate.areaText || mergedText).areaValue > 0 ||
      candidate.bedrooms > 0 ||
      candidate.bathrooms > 0 ||
      /\b\d+\s*bhk\b/i.test(mergedText) ||
      /\b\d[\d,.]*\s*(sq\.?\s*ft|sqft|square feet)\b/i.test(mergedText)
  );
};

const isTypeRelevantForSelection = (propertyTypes = [], text = "", sourceUrl = "") => {
  if (!propertyTypes.length) {
    return true;
  }

  const haystack = lower(`${text} ${decodeURIComponent(sourceUrl || "")}`);
  const selectedTypeNames = new Set(propertyTypes.map((item) => lower(item.propertyTypeName)));
  const hintedType = inferHintedTypeName(haystack);

  if (hintedType) {
    return selectedTypeNames.has(lower(hintedType));
  }

  const selectedAreResidential = [...selectedTypeNames].every((entry) =>
    ["flat / apartment", "independent house", "villa", "pg / hostel"].includes(entry)
  );

  if (selectedAreResidential && /commercial|office|shop|warehouse|industrial|plot|land|farm/i.test(haystack)) {
    return false;
  }

  return true;
};

const isCandidateUsable = (candidate, pageUrl, filters) => {
  const mergedText = normalizeWhitespace(
    [candidate.title, candidate.description, candidate.locality, candidate.address, candidate.priceText, candidate.areaText].join(" ")
  );
  const sameAsPage = candidate.sourceUrl === pageUrl;
  const strongSignals = hasStrongListingSignals(candidate);

  if (!candidate.title || looksGenericTitle(candidate.title)) {
    return false;
  }

  if (!isTypeRelevantForSelection(filters.propertyTypes, mergedText, candidate.sourceUrl)) {
    return false;
  }

  if (!isLikelyListingOrDetailUrl(candidate.sourceUrl || "")) {
    return false;
  }

  if (/undefined|null/i.test(candidate.sourceUrl || "")) {
    return false;
  }

  if (sameAsPage && !isLikelyDetailPageUrl(candidate.sourceUrl || "")) {
    return false;
  }

  if (sameAsPage && !strongSignals) {
    return false;
  }

  return true;
};

const getElementText = ($root, selectors) => {
  for (const selector of selectors) {
    const match = normalizeWhitespace($root.find(selector).first().text() || $root.find(selector).first().attr("content") || "");
    if (match) {
      return match;
    }
  }
  return "";
};

const getElementImages = ($root, baseUrl) =>
  unique(
    $root
      .find("img")
      .map((_, element) =>
        toAbsoluteUrl(
          element.attribs.src ||
            element.attribs["data-src"] ||
            element.attribs["data-original"] ||
            element.attribs["data-lazy-src"] ||
            "",
          baseUrl
        )
      )
      .get()
      .filter(Boolean)
  );

const getElementAnchor = ($root, baseUrl) => {
  const href =
    $root.find("a[href]").first().attr("href") ||
    $root.attr("href") ||
    $root.find("[data-url]").first().attr("data-url") ||
    "";
  return toAbsoluteUrl(href, baseUrl);
};

const scoreCandidate = (candidate, baseUrl, keywords) => {
  const combinedText = normalizeWhitespace(
    [candidate.title, candidate.description, candidate.locality, candidate.address, candidate.priceText].join(" ")
  );

  let score = 0;
  if (candidate.title && candidate.title.length >= 8) {
    score += 2;
  }
  if (candidate.price > 0 || candidate.priceText) {
    score += 2;
  }
  if (candidate.locality || candidate.address) {
    score += 1;
  }
  if (candidate.areaText) {
    score += 1;
  }
  if (candidate.images?.length) {
    score += 1;
  }
  if (candidate.sourceUrl && candidate.sourceUrl !== baseUrl) {
    score += 2;
  }
  if (parseBedroomCount(combinedText) > 0 || parseBathroomCount(combinedText) > 0) {
    score += 1;
  }

  score += Math.min(4, scoreKeywordHits(combinedText, keywords));

  if (candidate.title && lower(candidate.title) === lower(candidate.sourceName)) {
    score -= 2;
  }

  return score;
};

const extractSchemaCandidates = (jsonLdRecords, pageUrl, sourceName, filters) => {
  const items = flattenJsonLd(jsonLdRecords);
  const candidates = [];
  const discoveredUrls = [];
  const keywords = buildKeywordList(filters);

  for (const item of items) {
    const url = toAbsoluteUrl(item.url || item["@id"] || item.mainEntityOfPage, pageUrl);
    const address = item.address || {};
    const offers = item.offers || {};
    const images = unique([item.image, item.images].flat(2).filter((entry) => typeof entry === "string"));
    const candidate = {
      sourceName,
      sourceUrl: url || pageUrl,
      title: normalizeWhitespace(item.name || item.headline || item.alternateName || ""),
      description: normalizeWhitespace(item.description || ""),
      price: parsePriceValue(offers.price || item.price),
      priceText: normalizeWhitespace(
        offers.priceCurrency && offers.price ? `${offers.priceCurrency} ${offers.price}` : item.price || ""
      ),
      locality: normalizeWhitespace(address.addressLocality || address.name || item.areaServed?.name || ""),
      address: normalizeWhitespace(
        [address.streetAddress, address.addressLocality, address.addressRegion].filter(Boolean).join(", ")
      ),
      sellerName: normalizeWhitespace(
        item.seller?.name || item.provider?.name || item.author?.name || item.publisher?.name || ""
      ),
      sellerType: inferSellerType(
        [item.seller?.name, item.provider?.name, item.author?.name, item.publisher?.name].filter(Boolean).join(" ")
      ),
      images,
      areaText: normalizeWhitespace(
        item.floorSize?.value && item.floorSize?.unitCode
          ? `${item.floorSize.value} ${item.floorSize.unitCode}`
          : item.floorSize?.name || ""
      ),
      bedrooms: parseBedroomCount(`${item.numberOfRooms || ""} ${item.name || ""}`),
      bathrooms: parseBathroomCount(`${item.numberOfBathroomsTotal || ""} ${item.name || ""}`),
      rawSchema: item
    };

    if (url) {
      discoveredUrls.push(url);
    }

    if (scoreCandidate(candidate, pageUrl, keywords) >= 4) {
      candidates.push(candidate);
    }
  }

  return {
    candidates,
    discoveredUrls: unique(discoveredUrls)
  };
};

const extractBalancedJsonAfterToken = (text, token) => {
  const tokenIndex = text.indexOf(token);
  if (tokenIndex === -1) {
    return null;
  }

  const startIndex = text.slice(tokenIndex).search(/[\[{]/);
  if (startIndex === -1) {
    return null;
  }

  const absoluteStart = tokenIndex + startIndex;
  const opening = text[absoluteStart];
  const closing = opening === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let isEscaped = false;

  for (let index = absoluteStart; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (char === "\\") {
        isEscaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === opening) {
      depth += 1;
    }

    if (char === closing) {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(absoluteStart, index + 1));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
};

const extractEmbeddedStructuredData = (html) => {
  const $ = load(html);
  const payloads = [];

  $("script[type='application/json'], script#__NEXT_DATA__").each((_, element) => {
    const text = normalizeWhitespace($(element).html() || "");
    if (!text) {
      return;
    }
    try {
      payloads.push(JSON.parse(text));
    } catch {
      // Ignore invalid JSON blocks.
    }
  });

  $("script").each((_, element) => {
    const scriptText = $(element).html() || "";
    STRUCTURED_DATA_TOKENS.forEach((token) => {
      const parsed = extractBalancedJsonAfterToken(scriptText, token);
      if (parsed) {
        payloads.push(parsed);
      }
    });
  });

  return payloads;
};

const convertStructuredObjectToCandidate = (node, pageUrl, sourceName, filters) => {
  if (!node || typeof node !== "object") {
    return null;
  }

  const title = getFirstStringByKeys(node, [
    "title",
    "name",
    "headline",
    "heading",
    "projectname",
    "unitname"
  ]);
  const description = getFirstStringByKeys(node, ["description", "desc", "summary", "subtitle"]);
  const sourceUrl =
    toAbsoluteUrl(
      getFirstStringByKeys(node, ["url", "detailurl", "link", "permalink", "shareurl", "canonicalurl"]),
      pageUrl
    ) || pageUrl;
  const locality = getFirstStringByKeys(node, ["locality", "location", "sublocality", "areaname", "cityname"]);
  const address = getFirstStringByKeys(node, ["address", "streetaddress", "landmark"]);
  const priceText = getFirstStringByKeys(node, ["pricetext", "displayprice", "formattedprice", "price", "rent"]);
  const price = parsePriceValue(priceText || getFirstStringByKeys(node, ["amount", "minprice", "maxprice"]));
  const areaText = getFirstStringByKeys(node, [
    "areatext",
    "area",
    "size",
    "carpetarea",
    "builtuparea",
    "superbuiltuparea"
  ]);
  const bedrooms = parseBedroomCount(
    [
      getFirstStringByKeys(node, ["bhk", "bedrooms", "bedroom", "configuration"]),
      title,
      description
    ].join(" ")
  );
  const bathrooms = parseBathroomCount(
    [getFirstStringByKeys(node, ["bathrooms", "bathroom"]), title, description].join(" ")
  );
  const sellerName = getFirstStringByKeys(node, [
    "sellername",
    "ownername",
    "agentname",
    "brokername",
    "advertisername",
    "postedby"
  ]);
  const images = getAllUrlsByKeys(node, ["image", "images", "photo", "photos", "gallery"], pageUrl);
  const candidate = {
    sourceName,
    sourceUrl,
    title: normalizeWhitespace(title),
    description: normalizeWhitespace(description),
    price,
    priceText: normalizeWhitespace(priceText),
    locality: normalizeWhitespace(locality),
    address: normalizeWhitespace(address),
    sellerName: normalizeWhitespace(sellerName),
    sellerType: inferSellerType(sellerName),
    images,
    areaText: normalizeWhitespace(areaText),
    bedrooms,
    bathrooms,
    rawSchema: node
  };

  return scoreCandidate(candidate, pageUrl, buildKeywordList(filters)) >= 4 ? candidate : null;
};

const extractEmbeddedCandidates = (html, pageUrl, sourceName, filters) => {
  const payloads = extractEmbeddedStructuredData(html);
  const candidates = [];
  const detailUrls = [];

  const walk = (node) => {
    if (!node) {
      return;
    }

    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }

    if (typeof node !== "object") {
      return;
    }

    const candidate = convertStructuredObjectToCandidate(node, pageUrl, sourceName, filters);
    if (candidate) {
      candidates.push(candidate);
      if (candidate.sourceUrl) {
        detailUrls.push(candidate.sourceUrl);
      }
    }

    Object.values(node).forEach(walk);
  };

  payloads.forEach(walk);

  return {
    candidates,
    detailUrls: unique(detailUrls).filter((url) => url !== pageUrl)
  };
};

const extractAnchorCandidates = (html, baseUrl, filters) => {
  const matches = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const keywords = buildKeywordList(filters);
  const scored = [];

    for (const match of matches) {
      const url = toAbsoluteUrl(match[1], baseUrl);
      if (!url || !/^https?:/i.test(url) || !isLikelyListingOrDetailUrl(url)) {
        continue;
      }

    const text = stripTags(match[2]);
    const haystack = lower(`${url} ${text}`);
    const score = keywords.reduce((total, keyword) => total + (haystack.includes(keyword) ? 1 : 0), 0);

    if (score > 0) {
      scored.push({ url, score });
    }
  }

  return unique(
    scored
      .sort((left, right) => right.score - left.score)
      .slice(0, 30)
      .map((entry) => entry.url)
  );
};

const extractDomCandidates = (html, pageUrl, sourceName, filters) => {
  const $ = load(html);
  const keywords = buildKeywordList(filters);
  const candidates = [];
  const detailUrls = [];
  const signatures = new Set();
  const selector = [
    "article",
    "li",
    "[data-testid*='listing']",
    "[data-testid*='property']",
    "[class*='listing']",
    "[class*='property']",
    "[class*='result']",
    "[class*='card']"
  ].join(",");

  $(selector).each((_, element) => {
    const $element = $(element);
    const rawText = normalizeWhitespace($element.text());

    if (rawText.length < 45 || rawText.length > 2500) {
      return;
    }

    const keywordHits = scoreKeywordHits(rawText, keywords);
    const hasPriceSignal = parsePriceValue(rawText) > 0;
    const hasAreaSignal = parseArea(rawText).areaValue > 0;
    if (keywordHits < 1 && !hasPriceSignal && !hasAreaSignal) {
      return;
    }

    const sourceUrl = getElementAnchor($element, pageUrl);
    const title =
      getElementText($element, TITLE_SELECTORS) ||
      normalizeWhitespace($element.find("a").first().attr("title") || "") ||
      normalizeWhitespace($element.find("a").first().text() || "");
    const priceText = getElementText($element, PRICE_SELECTORS) || extractPriceText(rawText);
    const areaText = getElementText($element, AREA_SELECTORS) || parseArea(rawText).area;
    const locality = getElementText($element, LOCATION_SELECTORS);
    const description = getElementText($element, DESCRIPTION_SELECTORS) || rawText.slice(0, 420);
    const sellerName = getElementText($element, SELLER_SELECTORS);
    const images = getElementImages($element, pageUrl);
    const candidate = {
      sourceName,
      sourceUrl: sourceUrl || pageUrl,
      title: normalizeWhitespace(title),
      description: normalizeWhitespace(description),
      price: parsePriceValue(priceText || rawText),
      priceText: normalizeWhitespace(priceText),
      locality: normalizeWhitespace(locality),
      address: normalizeWhitespace(locality),
      sellerName: normalizeWhitespace(sellerName),
      sellerType: inferSellerType(sellerName || rawText),
      images,
      areaText: normalizeWhitespace(areaText),
      bedrooms: parseBedroomCount(rawText),
      bathrooms: parseBathroomCount(rawText),
      rawSchema: null
    };

    const score = scoreCandidate(candidate, pageUrl, keywords);
    const signature = `${candidate.sourceUrl}|${lower(candidate.title)}|${candidate.price}`;

    if (score >= 4 && !signatures.has(signature)) {
      signatures.add(signature);
      candidates.push(candidate);
      if (sourceUrl && sourceUrl !== pageUrl) {
        detailUrls.push(sourceUrl);
      }
    }
  });

  return {
    candidates,
    detailUrls: unique(detailUrls)
  };
};

const inferPropertyType = (propertyTypes, text) => {
  const exactMatch = propertyTypes.find((item) => lower(text).includes(lower(item.propertyTypeName)));
  if (exactMatch) {
    return exactMatch;
  }

  const typeName = Object.entries(PROPERTY_TYPE_HINTS).find(([, hints]) =>
    hints.some((hint) => lower(text).includes(lower(hint)))
  )?.[0];

  if (typeName) {
    return propertyTypes.find((item) => lower(item.propertyTypeName) === lower(typeName)) || null;
  }

  return propertyTypes.length === 1 ? propertyTypes[0] : null;
};

const inferPropertyCategory = (propertyCategories, propertyType, text) => {
  const normalizedText = lower(`${propertyType?.propertyTypeName || ""} ${text}`);

  const matchByName = propertyCategories.find((category) =>
    normalizedText.includes(lower(category.categoryName))
  );
  if (matchByName) {
    return matchByName;
  }

  const findCategory = (keyword) =>
    propertyCategories.find((category) => lower(category.categoryName) === lower(keyword));

  if (normalizedText.includes("warehouse") || normalizedText.includes("office") || normalizedText.includes("shop")) {
    return findCategory("Commercial") || propertyCategories[0] || null;
  }
  if (normalizedText.includes("industrial") || normalizedText.includes("factory")) {
    return findCategory("Industrial") || propertyCategories[0] || null;
  }
  if (normalizedText.includes("agricultural") || normalizedText.includes("farm")) {
    return findCategory("Agricultural") || propertyCategories[0] || null;
  }
  if (normalizedText.includes("pg") || normalizedText.includes("hostel")) {
    return (
      findCategory("PG / Hostel") ||
      findCategory("Residential") ||
      propertyCategories[0] ||
      null
    );
  }

  return findCategory("Residential") || propertyCategories[0] || null;
};

const matchByName = (items, text, field) => {
  const haystack = lower(text);
  return items.find((item) => haystack.includes(lower(item[field])));
};

const calculateQualityScore = (record) => {
  const signals = [
    record.title,
    record.price > 0,
    record.locality,
    record.address,
    record.areaValue > 0,
    record.bedrooms > 0,
    record.bathrooms > 0,
    record.images.length > 0,
    record.description,
    record.sourceUrl !== record.sourceRootUrl
  ].filter(Boolean).length;

  return Math.min(100, 30 + signals * 7);
};

const buildGeneratedSummary = (record) => {
  const parts = [
    record.title,
    record.locality ? `in ${record.locality}` : "",
    record.priceText ? `priced at ${record.priceText}` : "",
    record.area ? `with area ${record.area}` : "",
    record.bedrooms ? `${record.bedrooms} BHK` : "",
    record.sellerType ? `listed by ${record.sellerType.toLowerCase()}` : ""
  ].filter(Boolean);

  return normalizeWhitespace(parts.join(", "));
};

const mapCandidateToProperty = ({
  candidate,
  job,
  source,
  state,
  cities,
  propertyTypes,
  propertyCategories
}) => {
  const mergedText = normalizeWhitespace(
    [
      candidate.title,
      candidate.description,
      candidate.locality,
      candidate.address,
      candidate.priceText
    ].join(" ")
  );

  const city = matchByName(cities, mergedText, "cityName") || (cities.length === 1 ? cities[0] : null);
  const propertyType = inferPropertyType(propertyTypes, mergedText);
  const propertyCategory = inferPropertyCategory(propertyCategories, propertyType, mergedText);

  if (!city || !propertyType || !propertyCategory || !candidate.title) {
    return null;
  }

  if (!isTypeRelevantForSelection(propertyTypes, mergedText, candidate.sourceUrl || source.rootUrl)) {
    return null;
  }

  if (looksGenericTitle(candidate.title)) {
    return null;
  }

  const area = parseArea(candidate.areaText || mergedText);
  const bedrooms = candidate.bedrooms || parseBedroomCount(mergedText);
  const bathrooms = candidate.bathrooms || parseBathroomCount(mergedText);
  const price = candidate.price || parsePriceValue(candidate.priceText || mergedText);
  const sourceUrl = candidate.sourceUrl || source.rootUrl;
  const propertyHash = createPropertyHash(
    job.organizationId.toString(),
    source._id.toString(),
    normalizeWhitespace(candidate.title),
    city.cityName,
    `${price}`,
    candidate.locality || "",
    area.area || "",
    sourceUrl
  );

  const record = {
    organizationId: job.organizationId,
    jobId: job._id,
    sourceId: source._id,
    stateId: state._id,
    cityId: city._id,
    propertyTypeId: propertyType._id,
    propertyCategoryId: propertyCategory._id,
    title: candidate.title,
    price,
    priceText: candidate.priceText || (price ? `INR ${price.toLocaleString("en-IN")}` : ""),
    location: `${city.cityName}, ${state.stateName}`,
    locality: candidate.locality || city.cityName,
    address: candidate.address || `${city.cityName}, ${state.stateName}`,
    area: area.area,
    areaValue: area.areaValue,
    areaUnit: area.areaUnit,
    bedrooms,
    bathrooms,
    balconies: 0,
    furnishing: "",
    ownership: "",
    facing: "",
    floor: "",
    sellerName: candidate.sellerName || "",
    sellerType: candidate.sellerType || inferSellerType(candidate.description),
    description: candidate.description || candidate.title,
    amenities: [],
    images: candidate.images || [],
    sourceName: source.sourceName,
    sourceRootUrl: source.rootUrl,
    sourceUrl,
    rawData: {
      extractedAt: new Date().toISOString(),
      sourceUrl,
      schema: candidate.rawSchema || null,
      extractionSignals: {
        title: Boolean(candidate.title),
        price: Boolean(price),
        area: Boolean(area.areaValue),
        locality: Boolean(candidate.locality),
        images: (candidate.images || []).length
      }
    },
    normalizedData: {
      state: state.stateName,
      city: city.cityName,
      propertyType: propertyType.propertyTypeName,
      category: propertyCategory.categoryName,
      price,
      locality: candidate.locality || city.cityName,
      areaValue: area.areaValue,
      areaUnit: area.areaUnit
    },
    aiSummary: "",
    aiTags: unique([city.cityName, propertyType.propertyTypeName, propertyCategory.categoryName, source.sourceName]),
    aiScore: 0,
    propertyHash,
    isDuplicate: false,
    duplicateStatus: "UNIQUE",
    scrapedAt: dayjs().toDate()
  };

  const qualityScore = calculateQualityScore(record);
  if (qualityScore < 45 || (!hasStrongListingSignals(candidate) && record.sourceUrl === record.sourceRootUrl)) {
    return null;
  }

  record.aiScore = qualityScore;
  record.aiSummary = buildGeneratedSummary(record);
  return record;
};

const createAbortableContext = (jobControl) => {
  const controller = new AbortController();
  jobControl.controllers.add(controller);
  return controller;
};

const ensureNotStopped = (jobControl) => {
  if (jobControl.stopped) {
    const error = new Error("Scraper job stopped by user.");
    error.code = "JOB_STOPPED";
    throw error;
  }
};

const fetchHtml = async (url, jobControl, callbacks = {}) => {
  let lastError = null;

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    ensureNotStopped(jobControl);
    const controller = createAbortableContext(jobControl);
    const timer = setTimeout(() => controller.abort(), 20000);

    try {
      callbacks.onAttempt?.(attempt, url);
      const target = new URL(url);
      const response = await fetch(url, {
        headers: {
          ...DEFAULT_HEADERS,
          referer: `${target.origin}/`,
          origin: target.origin
        },
        redirect: "follow",
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`Fetch failed with status ${response.status} for ${url}`);
      }

      callbacks.onSuccess?.(attempt, url);
      return await response.text();
    } catch (error) {
      lastError = error;
      callbacks.onRetry?.(attempt, error, url);
      if (attempt < 5) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 400));
      }
    } finally {
      clearTimeout(timer);
      jobControl.controllers.delete(controller);
    }
  }

  throw lastError || new Error(`Failed to fetch ${url}`);
};

const pauseWithStop = async (jobControl, ms) => {
  ensureNotStopped(jobControl);
  await new Promise((resolve) => setTimeout(resolve, ms));
  ensureNotStopped(jobControl);
};

const normalizeApifyActorId = (actorId = "") => actorId.replace(/\//g, "~");

const fetchApifyJson = async (path, jobControl, { method = "GET", body, searchParams = {}, timeoutMs = 30000 } = {}) => {
  if (!env.apifyToken) {
    throw new Error("APIFY_TOKEN is not configured on the backend. Add it before running Zillow sources.");
  }

  ensureNotStopped(jobControl);
  const controller = createAbortableContext(jobControl);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = new URL(`${APIFY_BASE_URL}${path}`);
    url.searchParams.set("token", env.apifyToken);
    Object.entries(searchParams).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, `${value}`);
      }
    });

    const response = await fetch(url, {
      method,
      headers: {
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const raw = await response.text();
    let payload = null;

    if (raw) {
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = raw;
      }
    }

    if (!response.ok) {
      const message =
        payload?.error?.message ||
        payload?.message ||
        (typeof payload === "string" ? payload : "") ||
        `Apify request failed with status ${response.status}.`;
      throw new Error(`Apify request failed with status ${response.status}: ${normalizeWhitespace(message)}`);
    }

    return payload;
  } finally {
    clearTimeout(timer);
    jobControl.controllers.delete(controller);
  }
};

const abortApifyRun = async (runId) => {
  if (!env.apifyToken || !runId) {
    return;
  }

  const url = new URL(`${APIFY_BASE_URL}/actor-runs/${runId}/abort`);
  url.searchParams.set("token", env.apifyToken);

  try {
    await fetch(url, { method: "POST" });
  } catch {
    // Ignore abort errors during teardown.
  }
};

const getApifyData = (payload) => payload?.data || payload || {};

const getFirstDefined = (...values) => values.find((value) => value !== undefined && value !== null && value !== "");

const toTitleCase = (value = "") =>
  normalizeWhitespace(
    `${value}`
      .replace(/[_-]+/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (char) => char.toUpperCase())
  );

const buildZillowDescription = (item, homeInfo) =>
  unique(
    [
      item.statusText,
      item.variableData?.text,
      homeInfo.homeType ? `${toTitleCase(homeInfo.homeType)} home` : "",
      homeInfo.homeStatusForHDP ? `Status ${toTitleCase(homeInfo.homeStatusForHDP)}` : "",
      item.brokerName ? `Listed by ${item.brokerName}` : ""
    ].map((entry) => normalizeWhitespace(entry))
  ).join(". ");

const mapZillowItemToCandidate = (item, source) => {
  const homeInfo = item?.hdpData?.homeInfo || {};
  const street = getFirstDefined(item.addressStreet, homeInfo.streetAddress);
  const city = getFirstDefined(item.addressCity, homeInfo.city);
  const state = getFirstDefined(item.addressState, homeInfo.state);
  const zipcode = getFirstDefined(item.addressZipcode, homeInfo.zipcode);
  const address = normalizeWhitespace(
    getFirstDefined(item.address, [street, city, state, zipcode].filter(Boolean).join(", "))
  );
  const normalizedHomeType = toTitleCase(homeInfo.homeType || "");
  const normalizedStatus = normalizeWhitespace(item.statusText || normalizedHomeType || "Property");
  const price = Number(getFirstDefined(item.unformattedPrice, homeInfo.price, 0)) || 0;
  const areaValue = Number(getFirstDefined(item.area, homeInfo.livingArea, 0)) || 0;
  const images = unique(
    [
      item.imgSrc,
      ...(Array.isArray(item.carouselPhotos) ? item.carouselPhotos.map((photo) => photo?.url || photo?.mixedSources?.jpeg?.[0]?.url) : []),
      ...(Array.isArray(homeInfo.photos) ? homeInfo.photos.map((photo) => photo?.mixedSources?.jpeg?.[0]?.url || photo?.url) : [])
    ].filter(Boolean)
  );

  return {
    sourceName: source.sourceName,
    sourceUrl: getFirstDefined(item.detailUrl, item.url, source.rootUrl),
    title: normalizeWhitespace([normalizedStatus, address].filter(Boolean).join(" - ")),
    description: buildZillowDescription(item, homeInfo),
    price,
    priceText: normalizeWhitespace(getFirstDefined(item.price, price ? `$${price.toLocaleString("en-US")}` : "")),
    locality: normalizeWhitespace([city, state].filter(Boolean).join(", ")),
    address,
    sellerName: normalizeWhitespace(getFirstDefined(item.brokerName, item.providerName, homeInfo.brokerId ? `Broker ${homeInfo.brokerId}` : "")),
    sellerType: inferSellerType(
      [
        item.brokerName,
        homeInfo.listing_sub_type?.is_FSBA ? "broker" : "",
        homeInfo.homeStatusForHDP
      ]
        .filter(Boolean)
        .join(" ")
    ),
    images,
    areaText: areaValue ? `${areaValue} sqft` : "",
    bedrooms: Number(getFirstDefined(item.beds, homeInfo.bedrooms, 0)) || 0,
    bathrooms: Number(getFirstDefined(item.baths, homeInfo.bathrooms, 0)) || 0,
    rawSchema: item
  };
};

const scrapeZillowListingsViaApify = async ({ source, jobControl, onProgress, onStage }) => {
  if (!source.rootUrl.includes("searchQueryState=")) {
    throw new Error("Zillow source URL must include searchQueryState. Paste a Zillow search-results URL from the browser.");
  }

  const actorId = normalizeApifyActorId(env.apifyZillowActorId);
  onStage?.("DISCOVERING", `Submitting ${source.sourceName} to the Apify Zillow actor.`);

  const input = {
    searchUrls: [{ url: source.rootUrl }],
    extractionMethod: ZILLOW_EXTRACTION_METHOD
  };

  const runResponse = await fetchApifyJson(`/acts/${actorId}/runs`, jobControl, {
    method: "POST",
    body: input
  });
  const run = getApifyData(runResponse);
  const runId = run.id;
  const datasetId = run.defaultDatasetId;

  if (!runId || !datasetId) {
    throw new Error("Apify did not return a run id or dataset id for the Zillow scrape.");
  }

  const aborter = () => abortApifyRun(runId);
  jobControl.aborters?.add(aborter);
  jobControl.remoteRuns?.add(runId);

  try {
    let latestRun = run;
    let pollCount = 0;

    while (!ZILLOW_TERMINAL_RUN_STATUSES.has(latestRun.status)) {
      pollCount += 1;
      onStage?.(
        "VISITING_SOURCE",
        `Apify Zillow actor is ${lower(latestRun.status || "running")} for ${source.sourceName}.`
      );
      await pauseWithStop(jobControl, 2500);
      const pollResponse = await fetchApifyJson(`/actor-runs/${runId}`, jobControl);
      latestRun = getApifyData(pollResponse);
    }

    if (latestRun.status !== "SUCCEEDED") {
      throw new Error(
        normalizeWhitespace(
          latestRun.statusMessage ||
            latestRun.statusDetail ||
            `Apify Zillow actor finished with status ${latestRun.status}.`
        )
      );
    }

    onStage?.("EXTRACTING", `Downloading Zillow result rows for ${source.sourceName} from Apify.`);
    const datasetItems = await fetchApifyJson(`/datasets/${datasetId}/items`, jobControl, {
      searchParams: {
        clean: "true",
        format: "json"
      },
      timeoutMs: 60000
    });

    const rows = Array.isArray(datasetItems) ? datasetItems : [];
    onProgress?.(1, 1);

    return {
      candidates: rows.map((item) => mapZillowItemToCandidate(item, source)).filter((candidate) => candidate.title && candidate.sourceUrl),
      visitedPages: Math.max(rows.length, pollCount, 1),
      retryCount: 0,
      totalFailed: 0,
      sourceLevelErrors: [],
      recoveryGuidance: [
        "For Zillow, use a Zillow results URL copied after all filters are applied so searchQueryState stays in the URL."
      ]
    };
  } finally {
    jobControl.aborters?.delete(aborter);
    jobControl.remoteRuns?.delete(runId);
  }
};

const extractCandidatesFromHtml = (html, pageUrl, source, filters) => {
  const jsonLdExtraction = extractSchemaCandidates(extractJsonLd(html), pageUrl, source.sourceName, filters);
  const embeddedExtraction = extractEmbeddedCandidates(html, pageUrl, source.sourceName, filters);
  const domExtraction = extractDomCandidates(html, pageUrl, source.sourceName, filters);
  const metaTitle = parseMeta(html, "property", "og:title") || parseMeta(html, "name", "title");
  const metaDescription =
    parseMeta(html, "property", "og:description") || parseMeta(html, "name", "description");
  const metaImage = parseMeta(html, "property", "og:image");
  const text = stripTags(html);
  const inlineCandidate =
    metaTitle || metaDescription
      ? [
          {
            sourceName: source.sourceName,
            sourceUrl: pageUrl,
            title: metaTitle,
            description: metaDescription,
            price: parsePriceValue(text),
            priceText: extractPriceText(text),
            locality: "",
            address: "",
            sellerName: "",
            sellerType: "",
            images: metaImage ? [metaImage] : [],
            areaText: parseArea(text).area,
            bedrooms: parseBedroomCount(text),
            bathrooms: parseBathroomCount(text),
            rawSchema: null
          }
        ]
      : [];

  const candidates = [
    ...jsonLdExtraction.candidates,
    ...embeddedExtraction.candidates,
    ...domExtraction.candidates,
    ...inlineCandidate
  ].filter((candidate) => isCandidateUsable(candidate, pageUrl, filters));

  const strongCandidateUrls = new Set(
    candidates
      .filter(
        (candidate) =>
          candidate.sourceUrl &&
          candidate.sourceUrl !== pageUrl &&
          hasStrongListingSignals(candidate)
      )
      .map((candidate) => candidate.sourceUrl)
  );

  const detailUrls = unique([
    ...jsonLdExtraction.discoveredUrls,
    ...embeddedExtraction.detailUrls,
    ...domExtraction.detailUrls,
    ...extractAnchorCandidates(html, pageUrl, filters)
  ]).filter(
    (url) =>
      url !== pageUrl &&
      !strongCandidateUrls.has(url) &&
      isLikelyListingOrDetailUrl(url) &&
      isTypeRelevantForSelection(filters.propertyTypes, "", url) &&
      !/undefined|null/i.test(url)
  );

  return { candidates, detailUrls };
};

export const scrapeSourceListings = async ({
  job,
  source,
  state,
  cities,
  propertyTypes,
  propertyCategories,
  jobControl,
  onProgress,
  onStage
}) => {
  const filters = { cities, propertyTypes, propertyCategories };
  const sourceAdapter = detectSourceAdapter(source.rootUrl);

  if (sourceAdapter === "ZILLOW_APIFY") {
    onStage?.("DISCOVERING", `Using Zillow adapter for ${source.sourceName}.`);
    const zillowResult = await scrapeZillowListingsViaApify({
      source,
      jobControl,
      onProgress,
      onStage
    });
    const mappedRecords = [];
    const seenHashes = new Set();

    for (const candidate of zillowResult.candidates) {
      ensureNotStopped(jobControl);
      const record = mapCandidateToProperty({
        candidate,
        job,
        source,
        state,
        cities,
        propertyTypes,
        propertyCategories
      });

      if (!record || seenHashes.has(record.propertyHash)) {
        continue;
      }

      const aiEnhancement = await enhancePropertyRecord(record);
      ensureNotStopped(jobControl);
      if (aiEnhancement) {
        record.aiSummary = aiEnhancement.aiSummary || record.aiSummary;
        record.aiTags = unique([...(record.aiTags || []), ...(aiEnhancement.aiTags || [])]);
        record.aiScore = Math.max(record.aiScore || 0, aiEnhancement.aiScore || 0);
      }

      seenHashes.add(record.propertyHash);
      mappedRecords.push(record);
    }

    return {
      records: mappedRecords.sort((left, right) => right.aiScore - left.aiScore),
      totalFailed: zillowResult.totalFailed,
      retryCount: zillowResult.retryCount,
      visitedPages: zillowResult.visitedPages,
      sourceLevelErrors: zillowResult.sourceLevelErrors,
      recoveryGuidance: unique(zillowResult.recoveryGuidance)
    };
  }

  let retryCount = 0;
  const sourceSearchUrls = await buildSearchEntryPoints(source, cities, propertyTypes);
  let rawCandidates = [];
  let totalFailed = 0;
  const sourceLevelErrors = [];
  const aggregateDetailUrls = [];
  const recoveryGuidance = [];
  let processedUrls = 0;
  const pendingEntryPoints = [...sourceSearchUrls];
  const visitedEntryPoints = new Set();
  const recoveryFingerprints = new Set();
  const maxEntryPoints = 18;
  onStage?.("DISCOVERING", `Discovering listing routes for ${source.sourceName}`);

  while (pendingEntryPoints.length && visitedEntryPoints.size < maxEntryPoints) {
    const entryPoint = pendingEntryPoints.shift();
    if (!entryPoint || visitedEntryPoints.has(entryPoint)) {
      continue;
    }

    visitedEntryPoints.add(entryPoint);

    try {
      onStage?.("VISITING_SOURCE", `Trying search URL ${entryPoint}`);
      const rootHtml = await fetchHtml(entryPoint, jobControl, {
        onAttempt: (attempt) =>
          onStage?.("VISITING_SOURCE", `Opening ${source.sourceName} search URL${attempt > 1 ? `, retry ${attempt}/5` : ""}`),
        onRetry: (attempt, error) => {
          retryCount += 1;
          onStage?.("RETRYING", `Retry ${attempt}/5 for ${source.sourceName}: ${error.message}`);
        }
      });
      onStage?.("EXTRACTING", `Applying extraction strategies on ${source.sourceName}`);
      const extraction = extractCandidatesFromHtml(rootHtml, entryPoint, source, filters);
      rawCandidates = rawCandidates.concat(extraction.candidates);
      aggregateDetailUrls.push(...extraction.detailUrls);
      const foundSignals = extraction.candidates.length + extraction.detailUrls.length;

      if (!foundSignals) {
        const recoveryKey = `empty:${entryPoint}`;
        if (!recoveryFingerprints.has(recoveryKey)) {
          recoveryFingerprints.add(recoveryKey);
          onStage?.("AI_FALLBACK", `No property cards detected on ${source.sourceName}. Generating alternate listing routes.`);
          const recovery = await buildAiRecoveryEntryPoints({
            source,
            state,
            cities,
            propertyTypes,
            failingUrl: entryPoint,
            errorMessage: "No listing cards or detail links were extracted from this search page.",
            statusCode: 0
          });

          recoveryGuidance.push(...recovery.guidance);
          const queuedUrls = recovery.urls.filter(
            (candidateUrl) => !visitedEntryPoints.has(candidateUrl) && !pendingEntryPoints.includes(candidateUrl)
          );

          if (queuedUrls.length) {
            retryCount += queuedUrls.length;
            pendingEntryPoints.push(...queuedUrls);
            onStage?.(
              "AI_FALLBACK",
              `Trying ${queuedUrls.length} alternate ${source.sourceName} listing route${queuedUrls.length > 1 ? "s" : ""}.`
            );
          }
        }
      }
    } catch (error) {
      totalFailed += 1;
      sourceLevelErrors.push(error.message);
      const statusCode = extractStatusCodeFromMessage(error.message);

      if (shouldAttemptAiRecovery({ errorMessage: error.message, statusCode })) {
        const recoveryKey = `${statusCode || "generic"}:${entryPoint}`;
        if (!recoveryFingerprints.has(recoveryKey)) {
          recoveryFingerprints.add(recoveryKey);
          onStage?.(
            "AI_FALLBACK",
            `Search route failed for ${source.sourceName}${statusCode ? ` (${statusCode})` : ""}. Generating alternate public result URLs.`
          );
          const recovery = await buildAiRecoveryEntryPoints({
            source,
            state,
            cities,
            propertyTypes,
            failingUrl: entryPoint,
            errorMessage: error.message,
            statusCode
          });

          recoveryGuidance.push(...recovery.guidance);
          const queuedUrls = recovery.urls.filter(
            (candidateUrl) => !visitedEntryPoints.has(candidateUrl) && !pendingEntryPoints.includes(candidateUrl)
          );

          if (queuedUrls.length) {
            retryCount += queuedUrls.length;
            pendingEntryPoints.push(...queuedUrls);
            onStage?.(
              "AI_FALLBACK",
              `Queued ${queuedUrls.length} AI-generated recovery URL${queuedUrls.length > 1 ? "s" : ""} for ${source.sourceName}.`
            );
          } else if (recovery.suspectedIssue) {
            onStage?.("AI_FALLBACK", recovery.suspectedIssue);
          }
        }
      }
    }
  }

  const detailUrls = shouldSkipDetailFollowups(source, rawCandidates) ? [] : unique(aggregateDetailUrls).slice(0, 20);

  if (!detailUrls.length && rawCandidates.length) {
    onStage?.("EXTRACTING", `Using strong summary-card extraction for ${source.sourceName}; blocked detail pages were skipped.`);
  }

  for (const detailUrl of detailUrls) {
    try {
      const html = await fetchHtml(detailUrl, jobControl, {
        onAttempt: (attempt) =>
          onStage?.("VISITING_DETAIL", `Scanning listing page ${processedUrls + 1}/${detailUrls.length}${attempt > 1 ? `, retry ${attempt}/5` : ""}`),
        onRetry: (attempt, error) => {
          retryCount += 1;
          onStage?.("RETRYING", `Retry ${attempt}/5 for listing page: ${error.message}`);
        }
      });
      const extraction = extractCandidatesFromHtml(html, detailUrl, source, filters);
      rawCandidates = rawCandidates.concat(
        extraction.candidates.map((candidate) => ({
          ...candidate,
          sourceUrl: candidate.sourceUrl || detailUrl
        }))
      );
    } catch {
      totalFailed += 1;
    }

    processedUrls += 1;
    onProgress?.(processedUrls, detailUrls.length || 1);
  }

  const mappedRecords = [];
  const seenHashes = new Set();

  for (const candidate of rawCandidates) {
    ensureNotStopped(jobControl);
    const record = mapCandidateToProperty({
      candidate,
      job,
      source,
      state,
      cities,
      propertyTypes,
      propertyCategories
    });

    if (!record || seenHashes.has(record.propertyHash)) {
      continue;
    }

    const aiEnhancement = await enhancePropertyRecord(record);
    ensureNotStopped(jobControl);
    if (aiEnhancement) {
      record.aiSummary = aiEnhancement.aiSummary || record.aiSummary;
      record.aiTags = unique([...(record.aiTags || []), ...(aiEnhancement.aiTags || [])]);
      record.aiScore = Math.max(record.aiScore || 0, aiEnhancement.aiScore || 0);
    }

    seenHashes.add(record.propertyHash);
    mappedRecords.push(record);
  }

  return {
    records: mappedRecords.sort((left, right) => right.aiScore - left.aiScore),
    totalFailed,
    retryCount,
    visitedPages: detailUrls.length + visitedEntryPoints.size,
    sourceLevelErrors,
    recoveryGuidance: unique(recoveryGuidance)
  };
};
