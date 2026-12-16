import { describe, expect, it, vi } from "vitest";
import { body } from "express-validator";
import { validate } from "../../src/middlewares/validator.middleware.js";
import { ApiError } from "../../src/utils/api-error.js";

describe("validate middleware", () => {
  it("calls next() when validationResult has no errors", async () => {
    const req = { body: { email: "user@example.com" } };
    const next = vi.fn();

    await body("email").isEmail().run(req);
    validate(req, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });

  it("throws 422 ApiError with field-mapped errors when validation fails", async () => {
    const req = { body: { email: "bad-email", username: "a" } };
    const next = vi.fn();

    await body("email").isEmail().withMessage("Email is invalid").run(req);
    await body("username")
      .isLength({ min: 3 })
      .withMessage("Username must be at least 3 characters long")
      .run(req);

    let thrown;
    try {
      validate(req, {}, next);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(ApiError);
    expect(thrown.statusCode).toBe(422);
    expect(thrown.message).toBe("Received data is not valid");
    expect(thrown.errors).toEqual([
      { email: "Email is invalid" },
      { username: "Username must be at least 3 characters long" },
    ]);
    expect(next).not.toHaveBeenCalled();
  });
});
