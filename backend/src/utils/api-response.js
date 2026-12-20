class ApiResponse {
  constructor(statusCode, data, message = "Success", pagination = undefined) {
    this.statusCode = statusCode;
    this.data = data;
    this.message = message;
    this.success = statusCode < 400;
    if (pagination !== undefined) {
      this.pagination = pagination;
    }
  }
}

const MAX_PAGINATION_PAGE = 10000;
const MAX_PAGINATION_LIMIT = 100;

const parsePagination = (query = {}) => {
  const parsedPage = Number.parseInt(query?.page, 10);
  const page = Math.min(
    MAX_PAGINATION_PAGE,
    Math.max(1, Number.isFinite(parsedPage) ? parsedPage : 1)
  );
  const parsedLimit = Number.parseInt(query?.limit, 10);
  const limit = Math.min(
    MAX_PAGINATION_LIMIT,
    Math.max(1, Number.isFinite(parsedLimit) ? parsedLimit : 50)
  );
  const skip = (page - 1) * limit;
  return { page, limit, skip };
};

const buildPagination = (page, limit, total) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
  hasNextPage: page * limit < total,
  hasPrevPage: page > 1,
});

export { ApiResponse, parsePagination, buildPagination };
