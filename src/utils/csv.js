const flattenRow = (value, prefix = "", bucket = {}) => {
  if (Array.isArray(value)) {
    bucket[prefix] = value
      .map((entry) => (typeof entry === "object" && entry !== null ? JSON.stringify(entry) : `${entry ?? ""}`))
      .join(" | ");
    return bucket;
  }

  if (value && typeof value === "object") {
    Object.entries(value).forEach(([key, entry]) => {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      flattenRow(entry, nextPrefix, bucket);
    });
    return bucket;
  }

  bucket[prefix] = value ?? "";
  return bucket;
};

export const toCsv = (rows) => {
  if (!rows.length) {
    return "";
  }

  const flattenedRows = rows.map((row) => flattenRow(row));
  const headers = [...new Set(flattenedRows.flatMap((row) => Object.keys(row)))];
  const escapeValue = (value) => `"${`${value ?? ""}`.replaceAll(`"`, `""`)}"`;

  return [
    headers.join(","),
    ...flattenedRows.map((row) => headers.map((header) => escapeValue(row[header])).join(","))
  ].join("\n");
};
