const safeUrl = (value = "") => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

export const getSourceHost = (value = "") => safeUrl(value)?.hostname.replace(/^www\./i, "").toLowerCase() || "";

export const isZillowSource = (value = "") => getSourceHost(value).includes("zillow.com");

export const isZillowSearchResultsUrl = (value = "") => {
  const url = safeUrl(value);
  if (!url) {
    return false;
  }

  return isZillowSource(value) && url.searchParams.has("searchQueryState");
};

export const detectSourceAdapter = (value = "") => {
  if (isZillowSource(value)) {
    return "ZILLOW_APIFY";
  }

  return "GENERIC_HTML";
};
