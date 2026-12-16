import { describe, expect, it } from "vitest";
import {
  ApiResponse,
  buildPagination,
  parsePagination,
} from "../../src/utils/api-response.js";

describe("ApiResponse", () => {
  it("marks status codes below 400 as success with default message", () => {
    const res = new ApiResponse(200, { id: "1" });

    expect(res.statusCode).toBe(200);
    expect(res.data).toEqual({ id: "1" });
    expect(res.message).toBe("Success");
    expect(res.success).toBe(true);
    expect(res.pagination).toBeUndefined();
    expect("pagination" in res).toBe(false);
  });

  it("accepts 201 and 3xx status codes as successful with custom message", () => {
    const created = new ApiResponse(201, { name: "Alpha" }, "Created");
    const redirect = new ApiResponse(302, null, "Found");

    expect(created.success).toBe(true);
    expect(created.message).toBe("Created");
    expect(redirect.success).toBe(true);
  });

  it("sets success to false when statusCode is 400 or higher", () => {
    const badRequest = new ApiResponse(400, null, "Bad request");
    const serverError = new ApiResponse(500, null, "Server error");

    expect(badRequest.success).toBe(false);
    expect(serverError.success).toBe(false);
  });

  it("attaches optional pagination metadata when provided", () => {
    const pagination = buildPagination(2, 10, 25);
    const res = new ApiResponse(200, [{ id: 1 }], "Fetched", pagination);

    expect(res.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });
  });

  it("parsePagination and buildPagination clamp bounds and handle empty totals", () => {
    expect(parsePagination()).toEqual({ page: 1, limit: 50, skip: 0 });
    expect(parsePagination({ page: "0", limit: "500" })).toEqual({
      page: 1,
      limit: 100,
      skip: 0,
    });
    expect(parsePagination({ page: "3", limit: "-5" })).toEqual({
      page: 3,
      limit: 1,
      skip: 2,
    });
    expect(buildPagination(1, 50, 0)).toEqual({
      page: 1,
      limit: 50,
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPrevPage: false,
    });
  });
});
