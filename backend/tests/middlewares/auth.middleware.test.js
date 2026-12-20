import { describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

vi.mock("../../src/models/user.models.js", () => ({
  User: {
    findById: vi.fn(),
  },
}));

vi.mock("../../src/models/projectmember.models.js", () => ({
  ProjectMember: {
    findOne: vi.fn(),
  },
}));

import { User } from "../../src/models/user.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import {
  optionalVerifyJWT,
  validateProjectPermission,
  verifyJWT,
} from "../../src/middlewares/auth.middleware.js";
import { ApiError } from "../../src/utils/api-error.js";

const flushAsync = () => new Promise((r) => setTimeout(r, 0));

const signTestAccessToken = (payload, secret = process.env.ACCESS_TOKEN_SECRET) =>
  jwt.sign(
    {
      tokenVersion: 0,
      tokenType: "access",
      ...payload,
    },
    secret,
    {
      algorithm: "HS256",
      issuer: "project-camp-api",
      audience: "project-camp-client",
    }
  );

describe("auth middleware", () => {
  describe("verifyJWT", () => {
    it("authenticates user from accessToken cookie and strips sensitive fields", async () => {
      const userId = new mongoose.Types.ObjectId().toString();
      const token = signTestAccessToken({ _id: userId });
      const safeUser = {
        _id: userId,
        username: "ananya",
        email: "a@test.com",
        tokenVersion: 0,
      };
      const leanMock = vi.fn().mockResolvedValueOnce(safeUser);
      const selectMock = vi.fn(() => ({ lean: leanMock }));
      User.findById.mockReturnValueOnce({ select: selectMock });

      const req = {
        cookies: { accessToken: token },
        header: vi.fn(),
      };
      const next = vi.fn();

      verifyJWT(req, {}, next);
      await flushAsync();

      expect(User.findById).toHaveBeenCalledWith(userId);
      expect(selectMock).toHaveBeenCalledWith(
        "-password -refreshToken -emailVerificationToken -emailVerificationExpiry -forgotPasswordToken -forgotPasswordExpiry"
      );
      expect(req.user).toEqual(safeUser);
      expect(next).toHaveBeenCalledWith();
    });

    it("authenticates user from Authorization Bearer header when cookie is absent", async () => {
      const userId = new mongoose.Types.ObjectId().toString();
      const token = signTestAccessToken({ _id: userId });
      const safeUser = { _id: userId, username: "kabir", tokenVersion: 0 };
      User.findById.mockReturnValueOnce({
        select: vi.fn(() => ({
          lean: vi.fn().mockResolvedValueOnce(safeUser),
        })),
      });

      const req = {
        cookies: {},
        header: vi.fn(() => `Bearer ${token}`),
      };
      const next = vi.fn();

      verifyJWT(req, {}, next);
      await flushAsync();

      expect(req.user).toEqual(safeUser);
      expect(next).toHaveBeenCalledWith();
    });

    it("passes 401 ApiError when neither cookie nor Bearer token is present", async () => {
      const req = {
        cookies: {},
        header: vi.fn(() => undefined),
      };
      const next = vi.fn();

      verifyJWT(req, {}, next);
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(401);
      expect(err.message).toBe("Unauthorized request");
    });

    it("passes 401 ApiError when token is invalid or signed with wrong secret", async () => {
      const badToken = jwt.sign({ _id: "123" }, "wrong-secret");
      const req = {
        cookies: { accessToken: badToken },
        header: vi.fn(),
      };
      const next = vi.fn();

      verifyJWT(req, {}, next);
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(401);
    });

    it("passes 401 ApiError when decoded user does not exist in DB", async () => {
      const userId = new mongoose.Types.ObjectId().toString();
      const token = signTestAccessToken({ _id: userId });
      User.findById.mockReturnValueOnce({
        select: vi.fn(() => ({
          lean: vi.fn().mockResolvedValueOnce(null),
        })),
      });

      const req = {
        cookies: { accessToken: token },
        header: vi.fn(),
      };
      const next = vi.fn();

      verifyJWT(req, {}, next);
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(401);
      expect(err.message).toBe("Invalid access token");
    });

    it("rejects revoked tokenVersion, refresh token used as access token, and raw Authorization without Bearer prefix", async () => {
      const userId = new mongoose.Types.ObjectId().toString();
      const staleToken = signTestAccessToken({ _id: userId, tokenVersion: 0 });
      User.findById.mockReturnValueOnce({
        select: vi.fn(() => ({
          lean: vi.fn().mockResolvedValueOnce({ _id: userId, tokenVersion: 1 }),
        })),
      });

      const staleNext = vi.fn();
      verifyJWT(
        { cookies: { accessToken: staleToken }, header: vi.fn() },
        {},
        staleNext
      );
      await flushAsync();
      expect(staleNext.mock.calls[0][0].statusCode).toBe(401);

      const refreshAsAccess = signTestAccessToken({
        _id: userId,
        tokenType: "refresh",
      });
      const typeNext = vi.fn();
      verifyJWT(
        { cookies: { accessToken: refreshAsAccess }, header: vi.fn() },
        {},
        typeNext
      );
      await flushAsync();
      expect(typeNext.mock.calls[0][0].statusCode).toBe(401);

      const rawNext = vi.fn();
      verifyJWT(
        { cookies: {}, header: vi.fn(() => staleToken) },
        {},
        rawNext
      );
      await flushAsync();
      expect(rawNext.mock.calls[0][0].statusCode).toBe(401);
    });
  });

  describe("optionalVerifyJWT", () => {
    it("calls next() without setting req.user when no token is provided", async () => {
      const req = {
        cookies: {},
        header: vi.fn(() => undefined),
      };
      const next = vi.fn();

      optionalVerifyJWT(req, {}, next);
      await flushAsync();

      expect(req.user).toBeUndefined();
      expect(next).toHaveBeenCalledWith();
    });

    it("attaches req.user when a valid accessToken is present", async () => {
      const userId = new mongoose.Types.ObjectId().toString();
      const token = signTestAccessToken({ _id: userId });
      const safeUser = { _id: userId, username: "ananya", tokenVersion: 0 };
      User.findById.mockReturnValueOnce({
        select: vi.fn(() => ({
          lean: vi.fn().mockResolvedValueOnce(safeUser),
        })),
      });

      const req = {
        cookies: {},
        header: vi.fn(() => `Bearer ${token}`),
      };
      const next = vi.fn();

      optionalVerifyJWT(req, {}, next);
      await flushAsync();

      expect(req.user).toEqual(safeUser);
      expect(next).toHaveBeenCalledWith();
    });

    it("ignores invalid tokens and calls next() without throwing", async () => {
      const badToken = jwt.sign({ _id: "123" }, "wrong-secret");
      const req = {
        cookies: { accessToken: badToken },
        header: vi.fn(),
      };
      const next = vi.fn();

      optionalVerifyJWT(req, {}, next);
      await flushAsync();

      expect(req.user).toBeUndefined();
      expect(next).toHaveBeenCalledWith();
    });
  });

  describe("validateProjectPermission", () => {
    it("rejects missing or invalid projectId with 400", async () => {
      const middleware = validateProjectPermission(["admin"]);
      const next = vi.fn();

      middleware({ params: { projectId: "not-an-objectid" }, user: { _id: "1" } }, {}, next);
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(400);
      expect(err.message).toBe("Invalid or missing project ID");
    });

    it("rejects non-members with 404", async () => {
      const projectId = new mongoose.Types.ObjectId().toString();
      const userId = new mongoose.Types.ObjectId().toString();
      ProjectMember.findOne.mockResolvedValueOnce(null);

      const middleware = validateProjectPermission(["admin", "member"]);
      const next = vi.fn();

      middleware({ params: { projectId }, user: { _id: userId } }, {}, next);
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(404);
      expect(err.message).toBe("Project not found or you are not a member");
    });

    it("rejects project members whose role is not in allowed roles with 403", async () => {
      const projectId = new mongoose.Types.ObjectId().toString();
      const userId = new mongoose.Types.ObjectId().toString();
      ProjectMember.findOne.mockResolvedValueOnce({ role: "member" });

      const middleware = validateProjectPermission(["admin", "project_admin"]);
      const req = { params: { projectId }, user: { _id: userId } };
      const next = vi.fn();

      middleware(req, {}, next);
      await flushAsync();

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(403);
      expect(err.message).toBe("You do not have permission to perform this action");
      expect(req.user.role).toBe("member");
    });

    it("attaches role to req.user and calls next() when role is permitted", async () => {
      const projectId = new mongoose.Types.ObjectId().toString();
      const userId = new mongoose.Types.ObjectId().toString();
      ProjectMember.findOne.mockResolvedValueOnce({ role: "project_admin" });

      const middleware = validateProjectPermission(["admin", "project_admin"]);
      const req = { params: { projectId }, user: { _id: userId } };
      const next = vi.fn();

      middleware(req, {}, next);
      await flushAsync();

      expect(req.user.role).toBe("project_admin");
      expect(next).toHaveBeenCalledWith();
    });
  });
});
