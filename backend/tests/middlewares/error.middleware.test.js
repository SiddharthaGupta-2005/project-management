import { describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import multer from "multer";
import { errorHandler } from "../../src/middlewares/error.middleware.js";
import { ApiError } from "../../src/utils/api-error.js";

function createMockRes() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("errorHandler middleware", () => {
  it("serializes ApiError with its statusCode, message, and errors without stack outside development", () => {
    process.env.NODE_ENV = "test";
    const err = new ApiError(409, "Conflict", [{ name: "Duplicate" }]);
    const res = createMockRes();

    errorHandler(err, {}, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(409);
    const body = res.json.mock.calls[0][0];
    expect(body).toEqual({
      statusCode: 409,
      message: "Conflict",
      success: false,
      errors: [{ name: "Duplicate" }],
    });
    expect(body.stack).toBeUndefined();
  });

  it("includes stack trace when NODE_ENV is development", () => {
    process.env.NODE_ENV = "development";
    const err = new ApiError(400, "Bad input");
    const res = createMockRes();

    errorHandler(err, {}, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].stack).toBeDefined();
  });

  it("maps multer.MulterError to 400", () => {
    const err = new multer.MulterError("LIMIT_FILE_SIZE");
    const res = createMockRes();

    errorHandler(err, {}, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0]).toMatchObject({
      statusCode: 400,
      message: err.message,
      success: false,
      errors: [],
    });
  });

  it("maps mongoose.Error without statusCode to 400", () => {
    const err = new mongoose.Error("Cast failed");
    const res = createMockRes();

    errorHandler(err, {}, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0]).toMatchObject({
      statusCode: 400,
      message: "Cast failed",
      success: false,
    });
  });

  it("preserves statusCode on non-ApiError errors and falls back to 500 and default message", () => {
    const customErr = new Error("Rate limited");
    customErr.statusCode = 429;
    const res1 = createMockRes();
    errorHandler(customErr, {}, res1, vi.fn());
    expect(res1.status).toHaveBeenCalledWith(429);
    expect(res1.json.mock.calls[0][0].message).toBe("Rate limited");

    const unknownErr = new Error("");
    const res2 = createMockRes();
    errorHandler(unknownErr, {}, res2, vi.fn());
    expect(res2.status).toHaveBeenCalledWith(500);
    expect(res2.json.mock.calls[0][0].message).toBe("Something went wrong");
  });
});
