import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";
import { User } from "../../src/models/user.models.js";
import { USER_TEMPORARY_TOKEN_EXPIRY } from "../../src/utils/constants.js";

describe("User model", () => {
  it("generates valid access token containing _id, email, and username", () => {
    const user = new User({
      username: "ananya",
      email: "ananya@example.com",
      password: "hashedpassword",
    });

    const token = user.generateAccessToken();
    const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);

    expect(decoded._id).toBe(user._id.toString());
    expect(decoded.email).toBe("ananya@example.com");
    expect(decoded.username).toBe("ananya");
  });

  it("generates valid refresh token containing _id", () => {
    const user = new User({
      username: "kabir",
      email: "kabir@example.com",
      password: "hashedpassword",
    });

    const token = user.generateRefreshToken();
    const decoded = jwt.verify(token, process.env.REFRESH_TOKEN_SECRET);

    expect(decoded._id).toBe(user._id.toString());
    expect(decoded.email).toBeUndefined();
  });

  it("generates temporary token with matching SHA-256 hash and 20-minute expiry", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T10:00:00.000Z"));

    const user = new User({
      username: "meera",
      email: "meera@example.com",
      password: "hashedpassword",
    });

    const { unHashedToken, hashedToken, tokenExpiry } =
      user.generateTemporaryToken();

    const expectedHash = crypto
      .createHash("sha256")
      .update(unHashedToken)
      .digest("hex");

    expect(unHashedToken).toMatch(/^[a-f0-9]{40}$/);
    expect(hashedToken).toBe(expectedHash);
    expect(tokenExpiry).toBe(
      new Date("2026-12-16T10:00:00.000Z").getTime() +
        USER_TEMPORARY_TOKEN_EXPIRY
    );
  });

  it("compares plaintext password against hashed password via isPasswordCorrect", async () => {
    const hashed = await bcrypt.hash("MySecret123", 10);
    const user = new User({
      username: "ananya",
      email: "ananya@example.com",
      password: hashed,
    });

    await expect(user.isPasswordCorrect("MySecret123")).resolves.toBe(true);
    await expect(user.isPasswordCorrect("WrongPass")).resolves.toBe(false);
  });

  it("hashes modified password in pre-save hook and skips hashing when unmodified", async () => {
    const user = new User({
      username: "ananya",
      email: "ananya@example.com",
      password: "PlainPassword123",
    });

    await new Promise((resolve, reject) => {
      User.schema.s.hooks.execPre("save", user, [], (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    expect(user.password).not.toBe("PlainPassword123");
    await expect(user.isPasswordCorrect("PlainPassword123")).resolves.toBe(true);

    const hashedAfterFirstSave = user.password;
    vi.spyOn(user, "isModified").mockReturnValue(false);
    const hashSpy = vi.spyOn(bcrypt, "hash");

    await new Promise((resolve, reject) => {
      User.schema.s.hooks.execPre("save", user, [], (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    expect(hashSpy).not.toHaveBeenCalled();
    expect(user.password).toBe(hashedAfterFirstSave);
  });
});
