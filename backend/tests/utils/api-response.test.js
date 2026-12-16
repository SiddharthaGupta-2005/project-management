import { describe, expect, it } from "vitest";
import { ApiResponse } from "../../src/utils/api-response.js";

describe("ApiResponse", () => {
  it("marks status codes below 400 as success with default message", () => {
    const res = new ApiResponse(200, { id: "1" });

    expect(res.statusCode).toBe(200);
    expect(res.data).toEqual({ id: "1" });
    expect(res.message).toBe("Success");
    expect(res.success).toBe(true);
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
});
