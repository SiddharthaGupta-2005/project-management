import fs from "fs";
import os from "os";
import path from "path";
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

  it("throws 422 ApiError with field-mapped errors and cleans up uploaded files when validation fails", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-val-"));
    const tempFile = path.join(tempDir, "orphan.txt");
    fs.writeFileSync(tempFile, "orphan");

    try {
      const req = {
        body: { email: "bad-email", username: "a" },
        files: [{ path: tempFile }],
      };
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
      expect(fs.existsSync(tempFile)).toBe(false);
      expect(next).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
