import crypto from "crypto";

const PRICE_REGEX =
  /(?:₹|rs\.?|inr)\s*([\d,.]+)\s*(crore|cr|lakh|lac|lakhs|lacs|thousand|k|million)?|([\d,.]+)\s*(crore|cr|lakh|lac|lakhs|lacs|thousand|k|million)/i;
const AREA_REGEX =
  /(\d[\d,.]*)\s*(sq\.?\s*ft|sqft|square feet|sq yd|sqyd|square yard|sq m|sqm|acre|acres)/i;
const BHK_REGEX = /(\d+)\s*(?:bhk|bed(?:room)?)/i;

const PROPERTY_TYPE_PATTERNS = {
  "Flat / Apartment": ["flat", "apartment", "condo", "condominium"],
  "Independent House": ["independent house", "independent floor", "builder floor", "house"],
  Villa: ["villa", "bungalow"],
  "Plot / Land": ["plot", "land", "site"],
  "Commercial Office": ["office", "workspace", "coworking"],
  "Commercial Shop": ["shop", "showroom", "retail", "store"],
  Warehouse: ["warehouse", "godown", "storage"],
  "PG / Hostel": ["pg", "hostel", "paying guest", "co-living", "coliving"],
  "Farm House": ["farm house", "farmhouse"],
  "Agricultural Land": ["agricultural land", "farmland", "farm land"],
  "Industrial Property": ["industrial", "factory", "shed"]
};

const CATEGORY_PATTERNS = {
  Residential: ["residential", "flat", "apartment", "house", "villa", "pg", "hostel"],
  Commercial: ["commercial", "office", "shop", "showroom", "warehouse", "retail"],
  Agricultural: ["agricultural", "farm", "farmland"],
  Industrial: ["industrial", "factory", "shed", "plant"]
};

const LISTING_PATTERNS = {
  SALE: ["sale", "buy", "purchase"],
  RENT: ["rent", "rental", "lease"],
  PG: ["pg", "hostel", "paying guest"]
};

const normalizeText = (value = "") => `${value}`.replace(/\s+/g, " ").trim();
const lower = (value = "") => normalizeText(value).toLowerCase();
const unique = (values = []) => [...new Set(values.filter(Boolean).map((value) => normalizeText(value)))];

class NormalizerService {
  parsePrice(text = "") {
    const value = normalizeText(text);
    const match = value.match(PRICE_REGEX);
    if (!match) {
      return { value: 0, currency: "INR", unit: "" };
    }

    const raw = Number((match[1] || match[3] || "").replace(/,/g, ""));
    const unit = lower(match[2] || match[4] || "");
    if (!Number.isFinite(raw)) {
      return { value: 0, currency: "INR", unit: "" };
    }

    let numericValue = raw;
    if (unit.includes("crore") || unit === "cr") {
      numericValue *= 10000000;
    } else if (unit.includes("lakh") || unit.includes("lac")) {
      numericValue *= 100000;
    } else if (unit === "k" || unit.includes("thousand")) {
      numericValue *= 1000;
    } else if (unit.includes("million")) {
      numericValue *= 1000000;
    }

    return {
      value: Math.round(numericValue),
      currency: "INR",
      unit
    };
  }

  parseArea(text = "") {
    const value = normalizeText(text);
    const match = value.match(AREA_REGEX);
    if (!match) {
      return { value: 0, unit: "", text: "" };
    }

    return {
      value: Number(match[1].replace(/,/g, "")) || 0,
      unit: lower(match[2]).replace(/\./g, ""),
      text: normalizeText(match[0])
    };
  }

  detectBHK(text = "") {
    const match = normalizeText(text).match(BHK_REGEX);
    return match ? Number(match[1]) : 0;
  }

  detectPropertyType(text = "", allowedTypes = []) {
    const haystack = lower(text);
    const matchedByAllowed = allowedTypes.find((entry) => haystack.includes(lower(entry.propertyTypeName || entry)));
    if (matchedByAllowed) {
      return matchedByAllowed.propertyTypeName || matchedByAllowed;
    }

    for (const [typeName, patterns] of Object.entries(PROPERTY_TYPE_PATTERNS)) {
      if (patterns.some((pattern) => haystack.includes(pattern))) {
        return typeName;
      }
    }

    return "";
  }

  detectCategory(text = "", allowedCategories = []) {
    const haystack = lower(text);
    const matchedByAllowed = allowedCategories.find((entry) => haystack.includes(lower(entry.categoryName || entry)));
    if (matchedByAllowed) {
      return matchedByAllowed.categoryName || matchedByAllowed;
    }

    for (const [categoryName, patterns] of Object.entries(CATEGORY_PATTERNS)) {
      if (patterns.some((pattern) => haystack.includes(pattern))) {
        return categoryName;
      }
    }

    return "";
  }

  detectListingType(text = "") {
    const haystack = lower(text);
    for (const [listingType, patterns] of Object.entries(LISTING_PATTERNS)) {
      if (patterns.some((pattern) => haystack.includes(pattern))) {
        return listingType;
      }
    }

    return "";
  }

  extractLocality(text = "", cityName = "") {
    const value = normalizeText(text);
    if (!value) {
      return "";
    }

    const city = normalizeText(cityName);
    const parts = value
      .split(/[|,\n]/)
      .map((part) => normalizeText(part))
      .filter(Boolean);

    const withoutCity = parts.find((part) => city && !lower(part).includes(lower(city)));
    if (withoutCity) {
      return withoutCity;
    }

    const aroundCity = city
      ? value.match(new RegExp(`([A-Za-z0-9\\s-]{3,})\\s*,?\\s*${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"))
      : null;

    return normalizeText(aroundCity?.[1] || parts[0] || "");
  }

  buildPropertyHash(data = {}) {
    const parts = unique([
      data.title,
      data.locality,
      data.price ? String(data.price) : "",
      data.areaValue ? String(data.areaValue) : "",
      data.areaUnit,
      data.bedrooms ? String(data.bedrooms) : "",
      data.listingType,
      data.detectedPropertyType || data.propertyType,
      data.detectedCategory || data.category
    ]);

    return crypto.createHash("sha256").update(parts.join("|")).digest("hex");
  }
}

export const normalizerService = new NormalizerService();
