import crypto from "crypto";
import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/models/user.models.js", () => ({
  User: {
    findOne: vi.fn(),
    findById: vi.fn(),
    findByIdAndUpdate: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("../../src/utils/mail.js", () => ({
  emailVerificationMailgenContent: vi.fn((username, url) => ({
    template: "verify",
    username,
    url,
  })),
  forgotPasswordMailgenContent: vi.fn((username, url) => ({
    template: "forgot",
    username,
    url,
  })),
  sendEmail: vi.fn().mockResolvedValue(undefined),
}));

import { User } from "../../src/models/user.models.js";
import {
  emailVerificationMailgenContent,
  forgotPasswordMailgenContent,
  sendEmail,
} from "../../src/utils/mail.js";
import {
  changeCurrentPassword,
  forgotPasswordRequest,
  getCurrentUser,
  loginUser,
  logoutUser,
  refreshAccessToken,
  registerUser,
  resendEmailVerification,
  resetForgotPassword,
  verifyEmail,
} from "../../src/controllers/auth.controllers.js";
import { ApiError } from "../../src/utils/api-error.js";

const flushAsync = () => new Promise((r) => setTimeout(r, 0));

function createMockRes() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
    cookie: vi.fn(),
    clearCookie: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  res.cookie.mockReturnValue(res);
  res.clearCookie.mockReturnValue(res);
  return res;
}

describe("auth controllers", () => {
  describe("registerUser", () => {
    it("creates user, generates temporary verification token, sends email, and returns 201", async () => {
      process.env.EMAIL_VERIFICATION_REDIRECT_URL =
        "http://localhost:5173/verify-email";
      const createdRecord = {
        _id: "u-1",
        username: "ananya",
        email: "ananya@example.com",
        generateTemporaryToken: vi.fn(() => ({
          unHashedToken: "plain-tok",
          hashedToken: "hashed-tok",
          tokenExpiry: 9999999,
        })),
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      const sanitizedUser = {
        _id: "u-1",
        username: "ananya",
        email: "ananya@example.com",
        isEmailVerified: false,
      };
      User.findOne.mockResolvedValueOnce(null);
      User.create.mockResolvedValueOnce(createdRecord);
      User.findById.mockReturnValueOnce({
        select: vi.fn().mockResolvedValueOnce(sanitizedUser),
      });

      const req = {
        body: {
          email: "ananya@example.com",
          username: "ananya",
          password: "password123",
          fullName: "Ananya Rao",
        },
        protocol: "http",
        get: vi.fn(() => "localhost:8000"),
      };
      const res = createMockRes();
      const next = vi.fn();

      registerUser(req, res, next);
      await flushAsync();

      expect(createdRecord.emailVerificationToken).toBe("hashed-tok");
      expect(createdRecord.emailVerificationExpiry).toBe(9999999);
      expect(createdRecord.save).toHaveBeenCalledWith({
        validateBeforeSave: false,
      });
      expect(emailVerificationMailgenContent).toHaveBeenCalledWith(
        "ananya",
        "http://localhost:5173/verify-email/plain-tok"
      );
      expect(sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "ananya@example.com",
          subject: "Please verify your email",
        })
      );
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json.mock.calls[0][0].data).toEqual({ user: sanitizedUser });
      expect(next).not.toHaveBeenCalled();
    });

    it("throws 409 when user with email or username already exists", async () => {
      User.findOne.mockResolvedValueOnce({ _id: "existing" });
      const next = vi.fn();

      registerUser(
        {
          body: { email: "A@Example.com", username: "Ananya", password: "123" },
        },
        createMockRes(),
        next
      );
      await flushAsync();

      expect(User.findOne).toHaveBeenCalledWith({
        $or: [{ username: "ananya" }, { email: "a@example.com" }],
      });
      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(409);
    });

    it("throws 500 when sanitized createdUser lookup returns null", async () => {
      User.findOne.mockResolvedValueOnce(null);
      User.create.mockResolvedValueOnce({
        _id: "u-1",
        username: "ananya",
        email: "a@example.com",
        generateTemporaryToken: () => ({
          unHashedToken: "u",
          hashedToken: "h",
          tokenExpiry: 1,
        }),
        save: vi.fn().mockResolvedValueOnce(undefined),
      });
      User.findById.mockReturnValueOnce({
        select: vi.fn().mockResolvedValueOnce(null),
      });

      const next = vi.fn();
      registerUser(
        {
          body: { email: "a@example.com", username: "ananya", password: "123" },
          protocol: "http",
          get: vi.fn(() => "localhost:8000"),
        },
        createMockRes(),
        next
      );
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err.statusCode).toBe(500);
    });
  });

  describe("loginUser", () => {
    it("throws 400 if neither username nor email is provided", async () => {
      const next = vi.fn();
      loginUser({ body: { password: "secret" } }, createMockRes(), next);
      await flushAsync();

      expect(next.mock.calls[0][0].statusCode).toBe(400);
    });

    it("throws 404 when user is not found", async () => {
      User.findOne.mockResolvedValueOnce(null);
      const next = vi.fn();
      loginUser(
        { body: { email: "nobody@example.com", password: "secret" } },
        createMockRes(),
        next
      );
      await flushAsync();

      expect(next.mock.calls[0][0].statusCode).toBe(404);
    });

    it("throws 401 when password is incorrect", async () => {
      User.findOne.mockResolvedValueOnce({
        _id: "u-1",
        isPasswordCorrect: vi.fn().mockResolvedValueOnce(false),
      });
      const next = vi.fn();
      loginUser(
        { body: { username: "ananya", password: "wrong" } },
        createMockRes(),
        next
      );
      await flushAsync();

      expect(next.mock.calls[0][0].statusCode).toBe(401);
    });

    it("sets httpOnly cookies (secure in production) and returns tokens + user on valid login", async () => {
      process.env.NODE_ENV = "production";
      const foundUser = {
        _id: "u-1",
        isPasswordCorrect: vi.fn().mockResolvedValueOnce(true),
      };
      const tokenUser = {
        _id: "u-1",
        generateAccessToken: vi.fn(() => "acc-tok"),
        generateRefreshToken: vi.fn(() => "ref-tok"),
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      const sanitizedUser = { _id: "u-1", username: "ananya" };

      User.findOne.mockResolvedValueOnce(foundUser);
      User.findById
        .mockResolvedValueOnce(tokenUser)
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValueOnce(sanitizedUser),
        });

      const res = createMockRes();
      const next = vi.fn();

      loginUser(
        { body: { email: "ANANYA@Example.com", password: "secret" } },
        res,
        next
      );
      await flushAsync();

      expect(User.findOne).toHaveBeenCalledWith({
        $or: [{ email: "ananya@example.com" }],
      });
      expect(res.cookie).toHaveBeenCalledWith("accessToken", "acc-tok", {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
      });
      expect(res.cookie).toHaveBeenCalledWith("refreshToken", "ref-tok", {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0].data).toEqual({
        user: sanitizedUser,
        accessToken: "acc-tok",
        refreshToken: "ref-tok",
      });
    });
  });

  describe("logoutUser & getCurrentUser", () => {
    it("clears stored refreshToken and auth cookies on logoutUser", async () => {
      User.findByIdAndUpdate.mockResolvedValueOnce({});
      const res = createMockRes();
      const next = vi.fn();

      logoutUser({ user: { _id: "u-1" } }, res, next);
      await flushAsync();

      expect(User.findByIdAndUpdate).toHaveBeenCalledWith(
        "u-1",
        { $set: { refreshToken: "" } },
        { new: true }
      );
      expect(res.clearCookie).toHaveBeenCalledWith("accessToken", {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
      });
      expect(res.clearCookie).toHaveBeenCalledWith("refreshToken", {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("returns req.user from getCurrentUser", async () => {
      const res = createMockRes();
      const user = { _id: "u-1", username: "ananya" };

      getCurrentUser({ user }, res, vi.fn());
      await flushAsync();

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0].data).toEqual(user);
    });
  });

  describe("email verification", () => {
    it("throws 400 when verificationToken param is missing", async () => {
      const next = vi.fn();
      verifyEmail({ params: {} }, createMockRes(), next);
      await flushAsync();

      expect(next.mock.calls[0][0].statusCode).toBe(400);
    });

    it("throws 400 when verification token is invalid or expired", async () => {
      User.findOne.mockResolvedValueOnce(null);
      const next = vi.fn();
      verifyEmail(
        { params: { verificationToken: "bad-token" } },
        createMockRes(),
        next
      );
      await flushAsync();

      expect(next.mock.calls[0][0].statusCode).toBe(400);
    });

    it("marks user verified and clears verification fields on valid token", async () => {
      const userDoc = {
        emailVerificationToken: "hash",
        emailVerificationExpiry: Date.now() + 10000,
        isEmailVerified: false,
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      User.findOne.mockResolvedValueOnce(userDoc);
      const res = createMockRes();

      verifyEmail(
        { params: { verificationToken: "raw-token" } },
        res,
        vi.fn()
      );
      await flushAsync();

      const expectedHash = crypto
        .createHash("sha256")
        .update("raw-token")
        .digest("hex");
      expect(User.findOne).toHaveBeenCalledWith({
        emailVerificationToken: expectedHash,
        emailVerificationExpiry: { $gt: expect.any(Number) },
      });
      expect(userDoc.isEmailVerified).toBe(true);
      expect(userDoc.emailVerificationToken).toBeUndefined();
      expect(userDoc.emailVerificationExpiry).toBeUndefined();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0].data).toEqual({
        isEmailVerified: true,
      });
    });

    it("resendEmailVerification handles missing user (404), already verified (409), and success (200)", async () => {
      const next1 = vi.fn();
      User.findById.mockResolvedValueOnce(null);
      resendEmailVerification({ user: { _id: "u-1" } }, createMockRes(), next1);
      await flushAsync();
      expect(next1.mock.calls[0][0].statusCode).toBe(404);

      const next2 = vi.fn();
      User.findById.mockResolvedValueOnce({ isEmailVerified: true });
      resendEmailVerification({ user: { _id: "u-1" } }, createMockRes(), next2);
      await flushAsync();
      expect(next2.mock.calls[0][0].statusCode).toBe(409);

      const userDoc = {
        email: "a@example.com",
        username: "ananya",
        isEmailVerified: false,
        generateTemporaryToken: () => ({
          unHashedToken: "new-tok",
          hashedToken: "new-hash",
          tokenExpiry: 123456,
        }),
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      User.findById.mockResolvedValueOnce(userDoc);
      const res3 = createMockRes();
      resendEmailVerification(
        {
          user: { _id: "u-1" },
          protocol: "https",
          get: vi.fn(() => "api.example.com"),
        },
        res3,
        vi.fn()
      );
      await flushAsync();
      expect(sendEmail).toHaveBeenCalled();
      expect(emailVerificationMailgenContent).toHaveBeenCalledWith(
        "ananya",
        "https://api.example.com/api/v1/auth/verify-email/new-tok"
      );
      expect(res3.status).toHaveBeenCalledWith(200);
    });
  });

  describe("refreshAccessToken", () => {
    it("throws 401 when refresh token is missing", async () => {
      const next = vi.fn();
      refreshAccessToken({ cookies: {}, body: {} }, createMockRes(), next);
      await flushAsync();

      expect(next.mock.calls[0][0].statusCode).toBe(401);
    });

    it("throws 401 when refresh token does not match stored user refreshToken", async () => {
      const token = jwt.sign({ _id: "u-1" }, process.env.REFRESH_TOKEN_SECRET);
      User.findById.mockResolvedValueOnce({
        _id: "u-1",
        refreshToken: "different-token",
      });

      const next = vi.fn();
      refreshAccessToken(
        { cookies: {}, body: { refreshToken: token } },
        createMockRes(),
        next
      );
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err.statusCode).toBe(401);
      expect(err.message).toBe("Refresh token is expired or used");
    });

    it("throws 401 when refresh JWT is invalid", async () => {
      const next = vi.fn();
      refreshAccessToken(
        { cookies: { refreshToken: "corrupt.jwt" }, body: {} },
        createMockRes(),
        next
      );
      await flushAsync();

      expect(next.mock.calls[0][0].statusCode).toBe(401);
    });

    it("rotates access and refresh tokens when refresh token is valid", async () => {
      const incoming = jwt.sign(
        { _id: "u-1" },
        process.env.REFRESH_TOKEN_SECRET
      );
      const userDoc = {
        _id: "u-1",
        refreshToken: incoming,
        generateAccessToken: vi.fn(() => "next-acc"),
        generateRefreshToken: vi.fn(() => "next-ref"),
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      User.findById
        .mockResolvedValueOnce(userDoc)
        .mockResolvedValueOnce(userDoc);

      const res = createMockRes();
      const next = vi.fn();
      refreshAccessToken(
        { cookies: { refreshToken: incoming }, body: {} },
        res,
        next
      );
      await flushAsync();

      expect(userDoc.refreshToken).toBe("next-ref");
      expect(res.cookie).toHaveBeenCalledWith(
        "accessToken",
        "next-acc",
        expect.any(Object)
      );
      expect(res.cookie).toHaveBeenCalledWith(
        "refreshToken",
        "next-ref",
        expect.any(Object)
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0].data).toEqual({
        accessToken: "next-acc",
        refreshToken: "next-ref",
      });
    });
  });

  describe("forgot, reset, and change password", () => {
    it("forgotPasswordRequest throws 404 for unknown email and sends email for existing user", async () => {
      const next1 = vi.fn();
      User.findOne.mockResolvedValueOnce(null);
      forgotPasswordRequest(
        { body: { email: "missing@example.com" } },
        createMockRes(),
        next1
      );
      await flushAsync();
      expect(next1.mock.calls[0][0].statusCode).toBe(404);

      process.env.FORGOT_PASSWORD_REDIRECT_URL =
        "http://localhost:5173/reset-password";
      const userDoc = {
        email: "a@example.com",
        username: "ananya",
        generateTemporaryToken: () => ({
          unHashedToken: "reset-raw",
          hashedToken: "reset-hash",
          tokenExpiry: 99999,
        }),
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      User.findOne.mockResolvedValueOnce(userDoc);
      const res = createMockRes();
      forgotPasswordRequest(
        { body: { email: "A@EXAMPLE.COM" } },
        res,
        vi.fn()
      );
      await flushAsync();

      expect(userDoc.forgotPasswordToken).toBe("reset-hash");
      expect(forgotPasswordMailgenContent).toHaveBeenCalledWith(
        "ananya",
        "http://localhost:5173/reset-password/reset-raw"
      );
      expect(sendEmail).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("resetForgotPassword handles invalid token (400) and updates password on valid token", async () => {
      const next1 = vi.fn();
      User.findOne.mockResolvedValueOnce(null);
      resetForgotPassword(
        { params: { resetToken: "expired" }, body: { newPassword: "newpass123" } },
        createMockRes(),
        next1
      );
      await flushAsync();
      expect(next1.mock.calls[0][0].statusCode).toBe(400);

      const userDoc = {
        forgotPasswordToken: "h",
        forgotPasswordExpiry: 123,
        password: "old",
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      User.findOne.mockResolvedValueOnce(userDoc);
      const res = createMockRes();
      resetForgotPassword(
        { params: { resetToken: "valid-raw" }, body: { newPassword: "newpass123" } },
        res,
        vi.fn()
      );
      await flushAsync();

      expect(userDoc.password).toBe("newpass123");
      expect(userDoc.forgotPasswordToken).toBeUndefined();
      expect(userDoc.forgotPasswordExpiry).toBeUndefined();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("changeCurrentPassword rejects incorrect old password (400) and saves new password", async () => {
      const next1 = vi.fn();
      User.findById.mockResolvedValueOnce({
        isPasswordCorrect: vi.fn().mockResolvedValueOnce(false),
      });
      changeCurrentPassword(
        { user: { _id: "u-1" }, body: { oldPassword: "bad", newPassword: "newpass" } },
        createMockRes(),
        next1
      );
      await flushAsync();
      expect(next1.mock.calls[0][0].statusCode).toBe(400);

      const userDoc = {
        password: "old",
        isPasswordCorrect: vi.fn().mockResolvedValueOnce(true),
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      User.findById.mockResolvedValueOnce(userDoc);
      const res = createMockRes();
      changeCurrentPassword(
        {
          user: { _id: "u-1" },
          body: { oldPassword: "old", newPassword: "newPassword123" },
        },
        res,
        vi.fn()
      );
      await flushAsync();
      expect(userDoc.password).toBe("newPassword123");
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });
});
