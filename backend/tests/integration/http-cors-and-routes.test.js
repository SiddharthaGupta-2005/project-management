import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { errorHandler } from "../../src/middlewares/error.middleware.js";
import { createAuthRateLimiter } from "../../src/middlewares/rate-limit.middleware.js";
import { sanitizeRequest } from "../../src/middlewares/sanitize.middleware.js";
import { User } from "../../src/models/user.models.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import {
  clearMongoCollections,
  startMemoryMongo,
  startTestSmtpServer,
  stopMemoryMongo,
} from "./helpers.js";

describe("Express HTTP wiring, CORS, cookies, and middleware order", () => {
  let mongo;
  let mongoUri;

  beforeAll(async () => {
    const started = await startMemoryMongo();
    mongo = started.mongo;
    mongoUri = started.uri;
  });

  beforeEach(async () => {
    await clearMongoCollections();
  });

  afterAll(async () => {
    await stopMemoryMongo(mongo);
  });

  it("serves root welcome endpoint and healthcheck endpoint", async () => {
    const rootRes = await request(app).get("/");
    expect(rootRes.status).toBe(200);
    expect(rootRes.body).toEqual({
      success: true,
      message: "Welcome to Project Camp Backend API v1.0.0",
    });

    const healthRes = await request(app).get("/api/v1/healthcheck/");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.success).toBe(true);
    expect(healthRes.body.data.status).toBe("OK");
  });

  it("handles unmatched routes via 404 middleware and serialized errorHandler response", async () => {
    const res = await request(app).get("/api/v1/nonexistent-endpoint");

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      statusCode: 404,
      success: false,
      message: "Route not found: /api/v1/nonexistent-endpoint",
      errors: [],
    });
  });

  it("matches configured CORS origins, credentials, and rejects disallowed origins", async () => {
    // Default app.js CORS_ORIGIN allows http://localhost:5173
    const allowedPreflight = await request(app)
      .options("/api/v1/projects/")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "PUT")
      .set("Access-Control-Request-Headers", "Authorization, Content-Type");

    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173"
    );
    expect(allowedPreflight.headers["access-control-allow-credentials"]).toBe(
      "true"
    );
    expect(allowedPreflight.headers["access-control-allow-methods"]).toContain(
      "PUT"
    );

    const blockedRes = await request(app)
      .get("/api/v1/healthcheck/")
      .set("Origin", "https://evil.example.com");
    expect(blockedRes.status).toBe(200);
    // Default app fallback passes a single string origin so CORS pins to http://localhost:5173
    expect(blockedRes.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173"
    );
  });

  it("serializes HttpOnly SameSite=Lax cookies over HTTP and authenticates via cookie or Bearer header", async () => {
    const user = await User.create({
      email: "cookieuser@example.com",
      username: "cookieuser",
      password: "Password123",
      isEmailVerified: true,
    });

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "cookieuser", password: "Password123" });

    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers["set-cookie"];
    expect(Array.isArray(setCookies)).toBe(true);
    expect(
      setCookies.some(
        (c) =>
          c.startsWith("accessToken=") &&
          c.includes("HttpOnly") &&
          c.includes("SameSite=Lax")
      )
    ).toBe(true);
    expect(
      setCookies.some(
        (c) =>
          c.startsWith("refreshToken=") &&
          c.includes("HttpOnly") &&
          c.includes("SameSite=Lax")
      )
    ).toBe(true);

    const agent = request.agent(app);
    await agent
      .post("/api/v1/auth/login")
      .send({ email: "cookieuser@example.com", password: "Password123" });

    const meRes = await agent.get("/api/v1/auth/current-user");
    expect(meRes.status).toBe(200);
    expect(meRes.body.data._id).toBe(user._id.toString());
    expect(meRes.body.data.password).toBeUndefined();

    const logoutRes = await agent.post("/api/v1/auth/logout");
    expect(logoutRes.status).toBe(200);
    expect(
      logoutRes.headers["set-cookie"].some(
        (c) => c.startsWith("accessToken=;") && c.includes("Expires=")
      )
    ).toBe(true);

    const afterLogout = await agent.get("/api/v1/auth/current-user");
    expect(afterLogout.status).toBe(401);
  });

  it("executes router middleware in exact security order: JWT -> projectId/RBAC -> express-validator", async () => {
    const admin = await User.create({
      email: "admin@example.com",
      username: "adminuser",
      password: "Password123",
    });
    const member = await User.create({
      email: "member@example.com",
      username: "memberuser",
      password: "Password123",
    });
    const outsider = await User.create({
      email: "outsider@example.com",
      username: "outsideruser",
      password: "Password123",
    });
    const project = await Project.create({
      name: "Security Order",
      createdBy: admin._id,
    });
    await ProjectMember.create({
      project: project._id,
      user: admin._id,
      role: "admin",
    });
    await ProjectMember.create({
      project: project._id,
      user: member._id,
      role: "member",
    });

    const memberToken = member.generateAccessToken();
    const adminToken = admin.generateAccessToken();
    const outsiderToken = outsider.generateAccessToken();

    // 1. Missing JWT stops at verifyJWT (401), even with invalid projectId
    const unauth = await request(app)
      .post("/api/v1/notes/not-an-id")
      .send({ content: "" });
    expect(unauth.status).toBe(401);

    // 2. Invalid projectId stops at validateProjectPermission (400)
    const badProj = await request(app)
      .post("/api/v1/notes/not-an-id")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ content: "" });
    expect(badProj.status).toBe(400);

    // 3. Valid JWT on non-member stops at membership check (404)
    const nonMember = await request(app)
      .post(`/api/v1/notes/${project._id}`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .send({ content: "" });
    expect(nonMember.status).toBe(404);

    // 4. Member without admin role stops at RBAC check (403) BEFORE validator (422)
    const forbiddenBeforeValidation = await request(app)
      .post(`/api/v1/notes/${project._id}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ content: "" });
    expect(forbiddenBeforeValidation.status).toBe(403);

    // 5. Admin passes JWT + RBAC, fails validator with 422
    const invalidPayload = await request(app)
      .post(`/api/v1/notes/${project._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ content: "   " });
    expect(invalidPayload.status).toBe(422);
    expect(invalidPayload.body.errors).toEqual([
      { content: "Note content is required" },
    ]);
  });

  it("enforces 16kb JSON body size limit through centralized errorHandler", async () => {
    const oversized = "x".repeat(25 * 1024);
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "a@test.com", password: oversized });

    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
  });

  it("matches comma-separated CORS_ORIGIN allowlist and omits header for disallowed origins", async () => {
    for (const modelName of Object.keys(mongoose.models)) {
      mongoose.deleteModel(modelName);
    }
    vi.resetModules();
    process.env.CORS_ORIGIN = "http://localhost:5173,https://app.projectcamp.dev";
    const { default: multiCorsApp } = await import("../../src/app.js");

    const secondOriginRes = await request(multiCorsApp)
      .get("/api/v1/healthcheck/")
      .set("Origin", "https://app.projectcamp.dev");
    expect(secondOriginRes.headers["access-control-allow-origin"]).toBe(
      "https://app.projectcamp.dev"
    );
    expect(secondOriginRes.headers["access-control-allow-credentials"]).toBe(
      "true"
    );

    const disallowedMultiRes = await request(multiCorsApp)
      .get("/api/v1/healthcheck/")
      .set("Origin", "https://evil.example.com");
    expect(
      disallowedMultiRes.headers["access-control-allow-origin"]
    ).toBeUndefined();
  });

  it("sets helmet security headers and disables x-powered-by", async () => {
    const res = await request(app).get("/api/v1/healthcheck/");

    expect(res.status).toBe(200);
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(res.headers["content-security-policy"]).toBeDefined();
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });

  it("enforces rate limiting (429) via createAuthRateLimiter on an isolated Express app", async () => {
    const rateLimitedApp = express();
    rateLimitedApp.use(
      "/api/v1/auth",
      createAuthRateLimiter({ limit: 2, windowMs: 60_000 })
    );
    rateLimitedApp.post("/api/v1/auth/login", (_req, res) => {
      res.status(200).json({ ok: true });
    });
    rateLimitedApp.use(errorHandler);

    const first = await request(rateLimitedApp).post("/api/v1/auth/login");
    const second = await request(rateLimitedApp).post("/api/v1/auth/login");
    const third = await request(rateLimitedApp).post("/api/v1/auth/login");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.body).toMatchObject({
      statusCode: 429,
      success: false,
      message: "Too many authentication attempts. Please try again later.",
    });
  });

  it("rejects non-string login payloads and sanitizes $ and . keys from query and body", async () => {
    await User.create({
      email: "safeuser@example.com",
      username: "safeuser",
      password: "Password123",
      isEmailVerified: true,
    });

    const nosqlEmailRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: { $ne: "" }, password: "Password123" });
    expect([400, 422]).toContain(nosqlEmailRes.status);
    expect(nosqlEmailRes.body.success).toBe(false);

    const arrayUserRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: ["safeuser"], password: "Password123" });
    expect([400, 422]).toContain(arrayUserRes.status);

    const objectPasswordRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "safeuser@example.com", password: { $gt: "" } });
    expect([400, 422]).toContain(objectPasswordRes.status);

    // Verify sanitizeRequest strips $ and . keys in-place on both body and query
    const probeApp = express();
    probeApp.use(express.json());
    probeApp.use(sanitizeRequest);
    probeApp.post("/probe", (req, res) => {
      res.status(200).json({ body: req.body, query: req.query });
    });

    const probeRes = await request(probeApp)
      .post("/probe?safe=1&$where=evil&user.role=admin")
      .send({
        safe: "ok",
        $ne: "injected",
        "dotted.key": "injected",
        nested: { $gt: 1, keep: "yes" },
      });

    expect(probeRes.status).toBe(200);
    expect(probeRes.body.query).toEqual({ safe: "1" });
    expect(probeRes.body.body).toEqual({
      safe: "ok",
      nested: { keep: "yes" },
    });
  });

  it("blocks unverified account login with 403 resend guidance and allows unauthenticated resend by email", async () => {
    const smtp = await startTestSmtpServer();
    process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
    process.env.MAILTRAP_SMTP_PORT = String(smtp.port);
    process.env.MAILTRAP_SMTP_USER = "test-user";
    process.env.MAILTRAP_SMTP_PASS = "test-pass";

    try {
      await User.create({
        email: "pending@example.com",
        username: "pendinguser",
        password: "Password123",
        isEmailVerified: false,
      });

      const unverifiedLogin = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "pending@example.com", password: "Password123" });

      expect(unverifiedLogin.status).toBe(403);
      expect(unverifiedLogin.body.success).toBe(false);
      expect(unverifiedLogin.body.message).toContain(
        "/api/v1/auth/resend-email-verification"
      );

      const resendRes = await request(app)
        .post("/api/v1/auth/resend-email-verification")
        .send({ email: "pending@example.com" });

      expect(resendRes.status).toBe(200);
      expect(resendRes.body.success).toBe(true);
      expect(smtp.messages).toHaveLength(1);
      expect(smtp.messages[0].decoded).toContain("verify-email/");
    } finally {
      await smtp.close();
    }
  });

  it("returns 404 for unauthenticated /images/... static paths", async () => {
    const res = await request(app).get("/images/example-attachment.txt");
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it("rejects non-string payloads on authenticated project, member, task, and note endpoints with 422", async () => {
    const admin = await User.create({
      email: "payloadadmin@example.com",
      username: "payloadadmin",
      password: "Password123",
      isEmailVerified: true,
    });
    const token = admin.generateAccessToken();
    const project = await Project.create({
      name: "Valid Project",
      createdBy: admin._id,
    });
    await ProjectMember.create({
      project: project._id,
      user: admin._id,
      role: "admin",
    });

    const cases = [
      ["post", "/api/v1/projects", { name: ["arr1", "arr2"] }],
      ["post", "/api/v1/projects", { name: { $ne: "x" } }],
      ["put", `/api/v1/projects/${project._id}`, { name: ["arr1", "arr2"] }],
      ["put", `/api/v1/projects/${project._id}`, { name: { $ne: "x" } }],
      [
        "post",
        `/api/v1/projects/${project._id}/members`,
        { email: ["x@example.com"], role: "member" },
      ],
      ["post", `/api/v1/tasks/${project._id}`, { title: ["t1"] }],
      ["post", `/api/v1/notes/${project._id}`, { content: ["n1"] }],
    ];

    for (const [method, url, payload] of cases) {
      const res = await request(app)
        [method](url)
        .set("Authorization", `Bearer ${token}`)
        .send(payload);
      expect(res.status, `${method.toUpperCase()} ${url} ${JSON.stringify(payload)}`).toBe(422);
      expect(res.body.success).toBe(false);
    }
  });

  it("returns 200 on healthcheck when MongoDB is connected and 503 when disconnected", async () => {
    const connectedRes = await request(app).get("/api/v1/healthcheck/");
    expect(connectedRes.status).toBe(200);
    expect(connectedRes.body.data.status).toBe("OK");
    expect(connectedRes.body.data.database).toBe("connected");

    await mongoose.disconnect();
    try {
      const disconnectedRes = await request(app).get("/api/v1/healthcheck/");
      expect(disconnectedRes.status).toBe(503);
      expect(disconnectedRes.body.success).toBe(false);
      expect(disconnectedRes.body.data.status).toBe("ERROR");
      expect(disconnectedRes.body.data.database).toBe("disconnected");
    } finally {
      await mongoose.connect(mongoUri);
    }
  });
});
