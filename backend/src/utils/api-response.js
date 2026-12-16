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

const parsePagination = (query = {}) => {
  const page = Math.max(1, Number.parseInt(query?.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query?.limit, 10) || 50)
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
