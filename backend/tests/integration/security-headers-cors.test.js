import fs from "node:fs";
import path from "node:path";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { errorHandler } from "../../src/middlewares/error.middleware.js";
import { User } from "../../src/models/user.models.js";
import {
  clearMongoCollections,
  startMemoryMongo,
  stopMemoryMongo,
} from "./helpers.js";

async function loadFreshApp(envOverrides = {}) {
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  for (const modelName of Object.keys(mongoose.models)) {
    mongoose.deleteModel(modelName);
  }
  vi.resetModules();
  const { default: freshApp } = await import("../../src/app.js");
  const { User: FreshUser } = await import("../../src/models/user.models.js");
  return { freshApp, FreshUser };
}

describe("Backend defensive security audit: helmet/CSP, CORS, cookies, errorHandler, and infra", () => {
  let mongo;

  beforeAll(async () => {
    const started = await startMemoryMongo();
    mongo = started.mongo;
  });

  beforeEach(async () => {
    await clearMongoCollections();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await stopMemoryMongo(mongo);
  });

  describe("1. Helmet & HTTP security headers", () => {
    it("sets helmet defensive headers and removes X-Powered-By on API and 404 responses", async () => {
      const okRes = await request(app).get("/api/v1/healthcheck/");
      expect(okRes.status).toBe(200);
      expect(okRes.headers["x-powered-by"]).toBeUndefined();
      expect(okRes.headers["x-content-type-options"]).toBe("nosniff");
      expect(okRes.headers["x-frame-options"]).toBe("SAMEORIGIN");
      expect(okRes.headers["referrer-policy"]).toBe("no-referrer");
      expect(okRes.headers["x-dns-prefetch-control"]).toBe("off");
      expect(okRes.headers["x-permitted-cross-domain-policies"]).toBe("none");
      expect(okRes.headers["strict-transport-security"]).toContain("max-age=");
      expect(okRes.headers["cross-origin-resource-policy"]).toBe("cross-origin");

      const csp = okRes.headers["content-security-policy"];
      expect(csp).toBeDefined();
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'self'");

      const notFoundRes = await request(app).get("/api/v1/unknown-security-probe");
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.headers["x-powered-by"]).toBeUndefined();
      expect(notFoundRes.headers["x-content-type-options"]).toBe("nosniff");
      expect(notFoundRes.headers["content-security-policy"]).toBeDefined();
    });
  });

  describe("2. Error handler stack & internal detail sanitization", () => {
    it("omits stack traces in production for 400 malformed JSON, 404, 413 oversized JSON, and 500 errors", async () => {
      process.env.NODE_ENV = "production";

      const badJsonRes = await request(app)
        .post("/api/v1/auth/login")
        .set("Content-Type", "application/json")
        .send("{bad-json");
      expect(badJsonRes.status).toBe(400);
      expect(badJsonRes.body.success).toBe(false);
      expect(badJsonRes.body.stack).toBeUndefined();

      const oversizedRes = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "a@b.com", password: "a".repeat(20 * 1024) });
      expect(oversizedRes.status).toBe(413);
      expect(oversizedRes.body.stack).toBeUndefined();

      const probeApp = express();
      probeApp.get("/boom", () => {
        throw new Error("Sensitive internal failure");
      });
      probeApp.use(errorHandler);

      const errRes = await request(probeApp).get("/boom");
      expect(errRes.status).toBe(500);
      expect(errRes.body.stack).toBeUndefined();
    });

    it("sanitizes raw internal 500 Error and Mongoose Error messages in NODE_ENV=production", async () => {
      process.env.NODE_ENV = "production";

      const probeApp = express();
      probeApp.get("/fs-error", () => {
        throw new Error("EACCES: permission denied, open '/app/secrets/jwt.key'");
      });
      probeApp.get("/mongoose-error", () => {
        throw new mongoose.Error.CastError("ObjectId", "bad-id", "_id");
      });
      probeApp.use(errorHandler);

      const fsRes = await request(probeApp).get("/fs-error");
      expect(fsRes.status).toBe(500);
      expect(fsRes.body.stack).toBeUndefined();
      expect(fsRes.body.message).toBe("Internal server error");
      expect(fsRes.body.message).not.toContain("/app/secrets/jwt.key");

      const castRes = await request(probeApp).get("/mongoose-error");
      expect(castRes.status).toBe(400);
      expect(castRes.body.stack).toBeUndefined();
      expect(castRes.body.message).toBe("Invalid request data");
      expect(castRes.body.message).not.toContain("Cast to ObjectId");
    });

    it("[GAP] reflects req.originalUrl in 404 JSON message", async () => {
      const res = await request(app).get("/api/v1/probe-path-reflection");
      expect(res.status).toBe(404);
      expect(res.body.message).toBe("Route not found: /api/v1/probe-path-reflection");
    });
  });

  describe("3. Cookie security flags and lifecycle", () => {
    it("enforces HttpOnly and SameSite=Lax by default, respects Strict, and forces Secure when SameSite=None", async () => {
      await User.create({
        email: "flags@example.com",
        username: "flagsuser",
        password: "Password123",
        isEmailVerified: true,
      });

      // Default test mode
      const defaultRes = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "flags@example.com", password: "Password123" });
      expect(defaultRes.status).toBe(200);
      const accessCookie = defaultRes.headers["set-cookie"].find((c) =>
        c.startsWith("accessToken=")
      );
      expect(accessCookie).toContain("HttpOnly");
      expect(accessCookie).toContain("SameSite=Lax");
      expect(accessCookie).not.toContain("Secure");
      expect(accessCookie).toContain("Path=/;");
      expect(accessCookie).toContain("Max-Age=");

      const refreshCookie = defaultRes.headers["set-cookie"].find((c) =>
        c.startsWith("refreshToken=")
      );
      expect(refreshCookie).toContain("HttpOnly");
      expect(refreshCookie).toContain("SameSite=Lax");
      expect(refreshCookie).not.toContain("Secure");
      expect(refreshCookie).toContain("Path=/api/v1/auth");
      expect(refreshCookie).toContain("Max-Age=");

      // SameSite=None forces Secure even if COOKIE_SECURE=false
      process.env.COOKIE_SAME_SITE = "none";
      process.env.COOKIE_SECURE = "false";
      const noneRes = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "flags@example.com", password: "Password123" });
      for (const name of ["accessToken=", "refreshToken="]) {
        const cookie = noneRes.headers["set-cookie"].find((c) =>
          c.startsWith(name)
        );
        expect(cookie).toContain("HttpOnly");
        expect(cookie).toContain("SameSite=None");
        expect(cookie).toContain("Secure");
      }

      // Invalid COOKIE_SAME_SITE safely falls back to Lax; Strict is honored
      process.env.COOKIE_SAME_SITE = "invalid-mode";
      const fallbackRes = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "flags@example.com", password: "Password123" });
      expect(fallbackRes.headers["set-cookie"][0]).toContain("SameSite=Lax");

      process.env.COOKIE_SAME_SITE = "strict";
      const strictRes = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "flags@example.com", password: "Password123" });
      expect(strictRes.headers["set-cookie"][0]).toContain("SameSite=Strict");
    });

    it("enforces Secure flag in NODE_ENV=production even if COOKIE_SECURE=false", async () => {
      await User.create({
        email: "prodflags@example.com",
        username: "prodflags",
        password: "Password123",
        isEmailVerified: true,
      });

      process.env.NODE_ENV = "production";
      delete process.env.COOKIE_SECURE;
      delete process.env.COOKIE_SAME_SITE;

      const prodRes = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "prodflags@example.com", password: "Password123" });
      expect(prodRes.status).toBe(200);
      for (const name of ["accessToken=", "refreshToken="]) {
        const cookie = prodRes.headers["set-cookie"].find((c) =>
          c.startsWith(name)
        );
        expect(cookie).toContain("HttpOnly");
        expect(cookie).toContain("Secure");
        expect(cookie).toContain("SameSite=Lax");
      }

      process.env.COOKIE_SECURE = "false";
      const overrideRes = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "prodflags@example.com", password: "Password123" });
      expect(overrideRes.status).toBe(200);
      for (const name of ["accessToken=", "refreshToken="]) {
        const cookie = overrideRes.headers["set-cookie"].find((c) =>
          c.startsWith(name)
        );
        expect(cookie).toContain("HttpOnly");
        expect(cookie).toContain("Secure");
      }
    });

    it("change-password clears DB refreshToken, increments tokenVersion, and emits Set-Cookie clearCookie headers", async () => {
      await User.create({
        email: "pwdchange@example.com",
        username: "pwdchange",
        password: "Password123",
        isEmailVerified: true,
      });

      const agent = request.agent(app);
      await agent
        .post("/api/v1/auth/login")
        .send({ email: "pwdchange@example.com", password: "Password123" });

      const changeRes = await agent
        .post("/api/v1/auth/change-password")
        .send({ oldPassword: "Password123", newPassword: "NewPassword456" });
      expect(changeRes.status).toBe(200);
      const cleared = changeRes.headers["set-cookie"];
      expect(Array.isArray(cleared)).toBe(true);
      expect(cleared.some((c) => c.startsWith("accessToken=;"))).toBe(true);
      expect(
        cleared.some(
          (c) => c.startsWith("refreshToken=;") && c.includes("Path=/api/v1/auth")
        )
      ).toBe(true);
    });
  });

  describe("4. Dynamic CORS allowlist & edge-case behavior", () => {
    it("blocks disallowed origins, scheme downgrades, suffix-lookalike domains, and Origin: null under configured allowlist", async () => {
      const { freshApp } = await loadFreshApp({
        NODE_ENV: "production",
        CORS_ORIGIN: "https://app.example.com, https://admin.example.com",
      });

      const allowedRes = await request(freshApp)
        .get("/api/v1/healthcheck/")
        .set("Origin", "https://admin.example.com");
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers["access-control-allow-origin"]).toBe(
        "https://admin.example.com"
      );
      expect(allowedRes.headers["access-control-allow-credentials"]).toBe("true");
      expect(allowedRes.headers.vary).toContain("Origin");

      const preflight = await request(freshApp)
        .options("/api/v1/projects/")
        .set("Origin", "https://app.example.com")
        .set("Access-Control-Request-Method", "DELETE")
        .set("Access-Control-Request-Headers", "X-Evil-Header");
      expect(preflight.status).toBe(204);
      expect(preflight.headers["access-control-allow-headers"]).toBe(
        "Content-Type,Authorization"
      );

      for (const badOrigin of [
        "https://evil.example.com",
        "http://app.example.com",
        "https://app.example.com.evil.com",
        "null",
      ]) {
        const res = await request(freshApp)
          .get("/api/v1/healthcheck/")
          .set("Origin", badOrigin);
        expect(
          res.headers["access-control-allow-origin"],
          `Origin ${badOrigin} must not be echoed`
        ).toBeUndefined();
      }
    });

    it("fails closed in production when CORS_ORIGIN is unset", async () => {
      await expect(
        loadFreshApp({
          NODE_ENV: "production",
          CORS_ORIGIN: undefined,
        })
      ).rejects.toThrow(/CORS_ORIGIN/);
    });

    it("rejects 'null' and '*' wildcard in CORS_ORIGIN at startup", async () => {
      await expect(
        loadFreshApp({
          NODE_ENV: "production",
          CORS_ORIGIN: "https://app.example.com,null",
        })
      ).rejects.toThrow(/null/i);

      await expect(
        loadFreshApp({
          NODE_ENV: "production",
          CORS_ORIGIN: "*",
        })
      ).rejects.toThrow(/\*/);
    });
  });

  describe("5. Backend Docker, .dockerignore, and Compose security posture", () => {
    it("confirms backend non-root USER node and documents .dockerignore and docker-compose gaps", () => {
      const backendRoot = process.cwd();
      const repoRoot = path.resolve(backendRoot, "..");

      const backendDockerfile = fs.readFileSync(
        path.join(backendRoot, "Dockerfile"),
        "utf8"
      );
      const backendDockerignore = fs.readFileSync(
        path.join(backendRoot, ".dockerignore"),
        "utf8"
      );
      const rootDockerignore = fs.readFileSync(
        path.join(repoRoot, ".dockerignore"),
        "utf8"
      );
      const composeYml = fs.readFileSync(
        path.join(repoRoot, "docker-compose.yml"),
        "utf8"
      );

      // Positive: backend runs as non-root user `node`
      expect(backendDockerfile).toMatch(/^\s*USER\s+node\s*$/m);
      expect(backendDockerfile).toContain("ENV NODE_ENV=production");

      // Positive: root .dockerignore ignores nested **/.env and **/.env.*
      expect(rootDockerignore).toContain("**/.env");
      expect(rootDockerignore).toContain("**/.env.*");

      // Positive: backend/.dockerignore ignores root .env and uploaded images
      expect(backendDockerignore).toMatch(/^\.env$/m);
      expect(backendDockerignore).toMatch(/^\.env\.\*$/m);
      expect(backendDockerignore).toContain("public/images/*");

      // [GAP] (Low L-04) backend/.dockerignore omits nested **/.env and key/cert patterns
      expect(backendDockerignore).not.toContain("**/.env");
      expect(backendDockerignore).not.toContain("*.pem");

      // Hardened docker-compose.yml: Secure cookies default true, cap_drop ALL, no-new-privileges, Mongo auth, Redis, Worker, Replicas & memory limits
      expect(composeYml).toContain("NODE_ENV: ${NODE_ENV:-production}");
      expect(composeYml).toContain("COOKIE_SECURE: ${COOKIE_SECURE:-true}");
      expect(composeYml).toContain("cap_drop:");
      expect(composeYml).toContain("no-new-privileges:true");
      expect(composeYml).toContain("MONGO_INITDB_ROOT_USERNAME:");
      expect(composeYml).toContain("redis:");
      expect(composeYml).toContain("worker:");
      expect(composeYml).toContain("replicas: ${BACKEND_REPLICAS:-2}");
      expect(composeYml).toContain("--max-old-space-size=512");
      expect(composeYml).toContain("MONGO_MAX_POOL_SIZE:");
    });
  });
});
