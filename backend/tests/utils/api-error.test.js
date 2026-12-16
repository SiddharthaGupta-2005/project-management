import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/utils/api-error.js";

describe("ApiError", () => {
  it("creates an error with statusCode and default properties", () => {
    const err = new ApiError(400);

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.statusCode).toBe(400);
    expect(err.message).toBe("Something went wrong");
    expect(err.data).toBeNull();
    expect(err.success).toBe(false);
    expect(err.errors).toEqual([]);
    expect(err.stack).toContain("api-error.test.js");
  });

  it("preserves custom message, errors array, and custom stack", () => {
    const fieldErrors = [{ email: "Email is invalid" }];
    const err = new ApiError(422, "Validation failed", fieldErrors, "custom-stack");

    expect(err.statusCode).toBe(422);
    expect(err.message).toBe("Validation failed");
    expect(err.errors).toEqual(fieldErrors);
    expect(err.success).toBe(false);
    expect(err.data).toBeNull();
    expect(err.stack).toBe("custom-stack");
  });
});
