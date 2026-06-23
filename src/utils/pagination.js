export const parsePaginationQuery = (
  query,
  {
    defaultPage = 1,
    defaultPageSize = 10,
    maxPageSize = 100,
    defaultSortBy = "createdAt",
    defaultSortOrder = "desc"
  } = {}
) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || defaultPage);
  const pageSize = Math.min(
    maxPageSize,
    Math.max(1, Number.parseInt(query.pageSize || query.limit, 10) || defaultPageSize)
  );
  const sortBy = typeof query.sortBy === "string" && query.sortBy.trim() ? query.sortBy.trim() : defaultSortBy;
  const sortOrder = `${query.sortOrder || defaultSortOrder}`.toLowerCase() === "asc" ? "asc" : "desc";
  const q = typeof query.q === "string" ? query.q.trim() : "";

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    sortBy,
    sortOrder,
    q
  };
};

export const buildSortStage = (sortBy, sortOrder, allowedSortMap = {}, fallback = { createdAt: -1 }) => {
  const key = allowedSortMap[sortBy];
  if (!key) {
    return fallback;
  }

  return {
    [key]: sortOrder === "asc" ? 1 : -1
  };
};

export const escapeRegex = (value = "") => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const buildPaginatedResponse = ({ records, total, page, pageSize, meta = {} }) => ({
  records,
  total,
  page,
  pageSize,
  totalPages: Math.max(1, Math.ceil(total / pageSize)),
  ...meta
});
