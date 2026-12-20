import crypto from "crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import app from "../../src/app.js";
import { errorHandler } from "../../src/middlewares/error.middleware.js";
import {
  accountAuthLimiter,
  apiLimiter,
  authLimiter,
  createApiRateLimiter,
  createAuthRateLimiter,
  sensitiveAuthLimiter,
} from "../../src/middlewares/rate-limit.middleware.js";
import { ProjectNote } from "../../src/models/note.models.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { SubTask } from "../../src/models/subtask.models.js";
import { Task } from "../../src/models/task.models.js";
import { User } from "../../src/models/user.models.js";
import {
  clearMongoCollections,
  snapshotUploadDir,
  startMemoryMongo,
  startTestSmtpServer,
  stopMemoryMongo,
} from "./helpers.js";

async function createVerifiedUser({
  email,
  username,
  password = "Password123",
  isEmailVerified = true,
}) {
  const user = await User.create({
    email,
    username,
    fullName: username,
    password,
    isEmailVerified,
  });
  return {
    user,
    token: user.generateAccessToken(),
  };
}

async function createProjectWithRoles() {
  const { user: admin, token: adminToken } = await createVerifiedUser({
    email: "admin@tenant-a.test",
    username: "admin_a",
  });
  const { user: projectAdmin, token: projectAdminToken } =
    await createVerifiedUser({
      email: "pa@tenant-a.test",
      username: "pa_a",
    });
  const { user: member, token: memberToken } = await createVerifiedUser({
    email: "member@tenant-a.test",
    username: "member_a",
  });
  const { user: outsider, token: outsiderToken } = await createVerifiedUser({
    email: "outsider@tenant-b.test",
    username: "outsider_b",
  });

  const projectA = await Project.create({
    name: "Tenant A Project",
    description: "Primary workspace",
    createdBy: admin._id,
  });
  const projectB = await Project.create({
    name: "Tenant B Project",
    description: "Separate tenant workspace",
    createdBy: outsider._id,
  });

  await ProjectMember.create([
    { project: projectA._id, user: admin._id, role: "admin" },
    { project: projectA._id, user: projectAdmin._id, role: "project_admin" },
    { project: projectA._id, user: member._id, role: "member" },
    { project: projectB._id, user: outsider._id, role: "admin" },
  ]);

  const taskA = await Task.create({
    title: "Tenant A Task",
    description: "Scoped task",
    project: projectA._id,
    assignedBy: admin._id,
    assignedTo: member._id,
  });
  const subTaskA = await SubTask.create({
    title: "Tenant A SubTask",
    task: taskA._id,
    createdBy: admin._id,
  });
  const noteA = await ProjectNote.create({
    project: projectA._id,
    createdBy: admin._id,
    content: "Confidential Tenant A note",
  });

  return {
    admin,
    adminToken,
    projectAdmin,
    projectAdminToken,
    member,
    memberToken,
    outsider,
    outsiderToken,
    projectA,
    projectB,
    taskA,
    subTaskA,
    noteA,
  };
}

const LOOPBACK_IPS = ["::ffff:127.0.0.1", "127.0.0.1", "::1"];

async function resetRateLimiters() {
  await Promise.all(
    LOOPBACK_IPS.flatMap((ip) => [
      authLimiter.resetKey(ip),
      sensitiveAuthLimiter.resetKey(ip),
      apiLimiter.resetKey(ip),
    ])
  );
  expect(accountAuthLimiter).toBeDefined();
}

describe("OWASP ASVS Defensive Security Audit: Auth, Session/JWT, Rate Limits & Multi-Tenant RBAC", () => {
  let mongo;
  let uploads;

  beforeAll(async () => {
    const started = await startMemoryMongo();
    mongo = started.mongo;
    uploads = snapshotUploadDir();
  });

  beforeEach(async () => {
    await clearMongoCollections();
    await resetRateLimiters();
  });

  afterEach(() => {
    uploads.cleanupNewFiles();
  });

  afterAll(async () => {
    uploads.cleanupNewFiles();
    await resetRateLimiters();
    await stopMemoryMongo(mongo);
  });

  describe("1. Authentication, JWT validation, and Refresh Token lifecycle", () => {
    it("rejects missing, malformed, expired, wrong-secret, alg:none, and deleted-user JWTs with 401 across protected endpoints", async () => {
      const { user } = await createVerifiedUser({
        email: "jwtcheck@example.com",
        username: "jwtcheck",
      });
      const fakeId = new mongoose.Types.ObjectId().toString();
      const projectId = new mongoose.Types.ObjectId().toString();

      const expiredToken = jwt.sign(
        { _id: user._id.toString() },
        process.env.ACCESS_TOKEN_SECRET,
        { expiresIn: -10 }
      );
      const wrongSecretToken = jwt.sign(
        { _id: user._id.toString() },
        "completely-wrong-secret-key"
      );
      const refreshAsAccessToken = user.generateRefreshToken();
      const nonExistentUserToken = jwt.sign(
        { _id: fakeId },
        process.env.ACCESS_TOKEN_SECRET
      );
      const nonObjectIdToken = jwt.sign(
        { _id: "not-a-valid-objectid" },
        process.env.ACCESS_TOKEN_SECRET
      );
      const unsignedHeader = Buffer.from(
        JSON.stringify({ alg: "none", typ: "JWT" })
      ).toString("base64url");
      const unsignedPayload = Buffer.from(
        JSON.stringify({ _id: user._id.toString() })
      ).toString("base64url");
      const algNoneToken = `${unsignedHeader}.${unsignedPayload}.`;

      const invalidAuthHeaders = [
        undefined,
        "Bearer ",
        "bearer invalid-case",
        "Bearer malformed.jwt.value",
        `Bearer ${expiredToken}`,
        `Bearer ${wrongSecretToken}`,
        `Bearer ${refreshAsAccessToken}`,
        `Bearer ${nonExistentUserToken}`,
        `Bearer ${nonObjectIdToken}`,
        `Bearer ${algNoneToken}`,
      ];

      const protectedRequests = [
        ["get", "/api/v1/auth/current-user"],
        ["post", "/api/v1/auth/logout"],
        ["post", "/api/v1/auth/change-password"],
        ["get", "/api/v1/projects"],
        ["post", "/api/v1/projects"],
        ["get", `/api/v1/projects/${projectId}`],
        ["get", `/api/v1/tasks/${projectId}`],
        ["get", `/api/v1/tasks/${projectId}/attachments/test.txt`],
        ["get", `/api/v1/notes/${projectId}`],
      ];

      for (const [method, url] of protectedRequests) {
        const unauthRes = await request(app)[method](url);
        expect(unauthRes.status, `${method.toUpperCase()} ${url}`).toBe(401);
      }

      for (const authHeader of invalidAuthHeaders) {
        const req = request(app).get("/api/v1/auth/current-user");
        if (authHeader) {
          req.set("Authorization", authHeader);
        }
        const res = await req;
        expect(res.status, `header=${authHeader}`).toBe(401);
        expect(res.body.success).toBe(false);
      }
    });

    it("gates login on email verification (403), validates tokens once (400 on reuse/invalid), and stores hashed refresh tokens", async () => {
      const smtp = await startTestSmtpServer();
      process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
      process.env.MAILTRAP_SMTP_PORT = String(smtp.port);
      process.env.MAILTRAP_SMTP_USER = "test-user";
      process.env.MAILTRAP_SMTP_PASS = "test-pass";
      process.env.EMAIL_VERIFICATION_REDIRECT_URL =
        "http://localhost:5173/verify-email";

      try {
        const regRes = await request(app).post("/api/v1/auth/register").send({
          email: "verifygate@example.com",
          username: "verifygate",
          password: "Password123",
        });
        expect(regRes.status).toBe(201);
        expect(regRes.body.data.user.isEmailVerified).toBe(false);

        const unverifiedLogin = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "verifygate@example.com", password: "Password123" });
        expect(unverifiedLogin.status).toBe(403);

        const badVerify = await request(app).get(
          "/api/v1/auth/verify-email/nonexistent-token"
        );
        expect(badVerify.status).toBe(400);

        const verifyToken = smtp.messages[0].decoded.match(
          /verify-email\/([a-f0-9]{40})/
        )[1];
        const okVerify = await request(app).get(
          `/api/v1/auth/verify-email/${verifyToken}`
        );
        expect(okVerify.status).toBe(200);

        const replayVerify = await request(app).get(
          `/api/v1/auth/verify-email/${verifyToken}`
        );
        expect(replayVerify.status).toBe(400);

        const loginRes = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "verifygate@example.com", password: "Password123" });
        expect(loginRes.status).toBe(200);

        const { refreshToken } = loginRes.body.data;
        const dbUser = await User.findOne({ username: "verifygate" });
        expect(dbUser.refreshToken).toBe(
          crypto.createHash("sha256").update(refreshToken).digest("hex")
        );
        expect(dbUser.refreshToken).not.toBe(refreshToken);

        // Wrong-secret / access-token-as-refresh / missing refreshToken rejections
        const missingRefresh = await request(app)
          .post("/api/v1/auth/refresh-token")
          .send({});
        expect(missingRefresh.status).toBe(401);

        const accessAsRefresh = await request(app)
          .post("/api/v1/auth/refresh-token")
          .send({ refreshToken: loginRes.body.data.accessToken });
        expect(accessAsRefresh.status).toBe(401);

        const tamperedRefresh = await request(app)
          .post("/api/v1/auth/refresh-token")
          .send({ refreshToken: `${refreshToken}tamper` });
        expect(tamperedRefresh.status).toBe(401);
      } finally {
        await smtp.close();
      }
    });

    it("revokes refresh tokens on logout, password change, and password reset, and rejects expired/invalid reset tokens (400/401)", async () => {
      const smtp = await startTestSmtpServer();
      process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
      process.env.MAILTRAP_SMTP_PORT = String(smtp.port);
      process.env.MAILTRAP_SMTP_USER = "test-user";
      process.env.MAILTRAP_SMTP_PASS = "test-pass";
      process.env.FORGOT_PASSWORD_REDIRECT_URL =
        "http://localhost:5173/reset-password";

      try {
        await createVerifiedUser({
          email: "session@example.com",
          username: "sessionuser",
        });

        // 1. Logout invalidates refreshToken
        const login1 = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "session@example.com", password: "Password123" });
        const { accessToken: acc1, refreshToken: ref1 } = login1.body.data;

        const logoutRes = await request(app)
          .post("/api/v1/auth/logout")
          .set("Authorization", `Bearer ${acc1}`);
        expect(logoutRes.status).toBe(200);

        const refreshAfterLogout = await request(app)
          .post("/api/v1/auth/refresh-token")
          .send({ refreshToken: ref1 });
        expect(refreshAfterLogout.status).toBe(401);

        // 2. Wrong oldPassword rejected (400); valid change-password revokes refreshToken
        const login2 = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "session@example.com", password: "Password123" });
        const { accessToken: acc2, refreshToken: ref2 } = login2.body.data;

        const badOldPass = await request(app)
          .post("/api/v1/auth/change-password")
          .set("Authorization", `Bearer ${acc2}`)
          .send({ oldPassword: "WrongPassword", newPassword: "Password456" });
        expect(badOldPass.status).toBe(400);

        const changeRes = await request(app)
          .post("/api/v1/auth/change-password")
          .set("Authorization", `Bearer ${acc2}`)
          .send({ oldPassword: "Password123", newPassword: "Password456" });
        expect(changeRes.status).toBe(200);

        const refreshAfterChange = await request(app)
          .post("/api/v1/auth/refresh-token")
          .send({ refreshToken: ref2 });
        expect(refreshAfterChange.status).toBe(401);

        // 3. Invalid/expired reset token rejected (400); valid reset revokes refreshToken
        const invalidReset = await request(app)
          .post("/api/v1/auth/reset-password/invalid-reset-token")
          .send({ newPassword: "Password789" });
        expect(invalidReset.status).toBe(400);

        const login3 = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "session@example.com", password: "Password456" });
        const { refreshToken: ref3 } = login3.body.data;

        await request(app)
          .post("/api/v1/auth/forgot-password")
          .send({ email: "session@example.com" });
        const resetToken = smtp.messages[0].decoded.match(
          /reset-password\/([a-f0-9]{40})/
        )[1];

        const resetRes = await request(app)
          .post(`/api/v1/auth/reset-password/${resetToken}`)
          .send({ newPassword: "Password789" });
        expect(resetRes.status).toBe(200);

        const replayReset = await request(app)
          .post(`/api/v1/auth/reset-password/${resetToken}`)
          .send({ newPassword: "Password000" });
        expect(replayReset.status).toBe(400);

        const refreshAfterReset = await request(app)
          .post("/api/v1/auth/refresh-token")
          .send({ refreshToken: ref3 });
        expect(refreshAfterReset.status).toBe(401);
      } finally {
        await smtp.close();
      }
    });
  });

  describe("2. Multi-tenant project isolation, RBAC enforcement, last-admin protection & mass-assignment", () => {
    it("isolates projects, members, tasks, subtasks, notes, and attachments across tenants (404/403)", async () => {
      const {
        adminToken,
        outsiderToken,
        member,
        projectA,
        projectB,
        taskA,
        subTaskA,
        noteA,
      } = await createProjectWithRoles();

      // Upload attachment to Project A
      const attRes = await request(app)
        .post(`/api/v1/tasks/${projectA._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Task with Tenant A file")
        .attach("attachments", Buffer.from("tenant-a-secret"), {
          filename: "secret.txt",
          contentType: "text/plain",
        });
      expect(attRes.status).toBe(201);
      const attachmentFilename = decodeURIComponent(
        attRes.body.data.attachments[0].url.split("/attachments/").pop()
      );

      // Outsider only sees Project B in GET /projects
      const listRes = await request(app)
        .get("/api/v1/projects")
        .set("Authorization", `Bearer ${outsiderToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].project._id).toBe(projectB._id.toString());

      // Non-member outsider is blocked across all Project A routes
      const outsiderChecks = [
        ["get", `/api/v1/projects/${projectA._id}`, 404],
        ["put", `/api/v1/projects/${projectA._id}`, 404, { name: "Hijacked" }],
        ["delete", `/api/v1/projects/${projectA._id}`, 404],
        ["get", `/api/v1/projects/${projectA._id}/members`, 404],
        [
          "post",
          `/api/v1/projects/${projectA._id}/members`,
          404,
          { email: "outsider@tenant-b.test", role: "admin" },
        ],
        [
          "put",
          `/api/v1/projects/${projectA._id}/members/${member._id}`,
          404,
          { newRole: "admin" },
        ],
        ["delete", `/api/v1/projects/${projectA._id}/members/${member._id}`, 404],
        ["get", `/api/v1/tasks/${projectA._id}`, 404],
        ["post", `/api/v1/tasks/${projectA._id}`, 404, { title: "Cross-tenant" }],
        ["get", `/api/v1/tasks/${projectA._id}/t/${taskA._id}`, 404],
        [
          "put",
          `/api/v1/tasks/${projectA._id}/t/${taskA._id}`,
          404,
          { title: "Hijack" },
        ],
        ["delete", `/api/v1/tasks/${projectA._id}/t/${taskA._id}`, 404],
        [
          "post",
          `/api/v1/tasks/${projectA._id}/t/${taskA._id}/subtasks`,
          404,
          { title: "Cross" },
        ],
        [
          "put",
          `/api/v1/tasks/${projectA._id}/st/${subTaskA._id}`,
          404,
          { isCompleted: true },
        ],
        ["delete", `/api/v1/tasks/${projectA._id}/st/${subTaskA._id}`, 404],
        ["get", `/api/v1/notes/${projectA._id}`, 404],
        ["get", `/api/v1/notes/${projectA._id}/n/${noteA._id}`, 404],
        ["post", `/api/v1/notes/${projectA._id}`, 404, { content: "Cross" }],
        [
          "put",
          `/api/v1/notes/${projectA._id}/n/${noteA._id}`,
          404,
          { content: "Cross" },
        ],
        ["delete", `/api/v1/notes/${projectA._id}/n/${noteA._id}`, 404],
        [
          "get",
          `/api/v1/tasks/${projectA._id}/attachments/${attachmentFilename}`,
          403,
        ],
      ];

      for (const [method, url, expectedStatus, body] of outsiderChecks) {
        const req = request(app)
          [method](url)
          .set("Authorization", `Bearer ${outsiderToken}`);
        if (body) req.send(body);
        const res = await req;
        expect(res.status, `${method.toUpperCase()} ${url}`).toBe(
          expectedStatus
        );
      }

      // Cross-project IDOR: Admin of Project B using Project B's ID in URL with Project A's child IDs / filename
      const crossProjectIdorChecks = [
        ["get", `/api/v1/tasks/${projectB._id}/t/${taskA._id}`, 404],
        [
          "put",
          `/api/v1/tasks/${projectB._id}/t/${taskA._id}`,
          404,
          { title: "Cross" },
        ],
        ["delete", `/api/v1/tasks/${projectB._id}/t/${taskA._id}`, 404],
        [
          "post",
          `/api/v1/tasks/${projectB._id}/t/${taskA._id}/subtasks`,
          404,
          { title: "Cross" },
        ],
        [
          "put",
          `/api/v1/tasks/${projectB._id}/st/${subTaskA._id}`,
          404,
          { isCompleted: true },
        ],
        ["delete", `/api/v1/tasks/${projectB._id}/st/${subTaskA._id}`, 404],
        ["get", `/api/v1/notes/${projectB._id}/n/${noteA._id}`, 404],
        [
          "put",
          `/api/v1/notes/${projectB._id}/n/${noteA._id}`,
          404,
          { content: "Cross" },
        ],
        ["delete", `/api/v1/notes/${projectB._id}/n/${noteA._id}`, 404],
        [
          "put",
          `/api/v1/projects/${projectB._id}/members/${member._id}`,
          404,
          { newRole: "admin" },
        ],
        ["delete", `/api/v1/projects/${projectB._id}/members/${member._id}`, 404],
        [
          "get",
          `/api/v1/tasks/${projectB._id}/attachments/${attachmentFilename}`,
          404,
        ],
      ];

      for (const [method, url, expectedStatus, body] of crossProjectIdorChecks) {
        const req = request(app)
          [method](url)
          .set("Authorization", `Bearer ${outsiderToken}`);
        if (body) req.send(body);
        const res = await req;
        expect(res.status, `IDOR ${method.toUpperCase()} ${url}`).toBe(
          expectedStatus
        );
      }
    });

    it("enforces RBAC boundaries across admin, project_admin, and member (403) and protects last remaining admin (400)", async () => {
      const {
        admin,
        adminToken,
        projectAdminToken,
        member,
        memberToken,
        projectA,
        taskA,
        subTaskA,
        noteA,
      } = await createProjectWithRoles();

      // Member role is forbidden (403) from admin/project_admin-only write actions
      const memberForbidden = [
        ["put", `/api/v1/projects/${projectA._id}`, { name: "New" }],
        ["delete", `/api/v1/projects/${projectA._id}`],
        [
          "put",
          `/api/v1/projects/${projectA._id}/workflow`,
          {
            workflowColumns: [
              { id: "todo", name: "To Do", category: "todo" },
              { id: "done", name: "Done", category: "done" },
            ],
          },
        ],
        [
          "put",
          `/api/v1/projects/${projectA._id}/labels`,
          { labels: ["blocked-label"] },
        ],
        [
          "post",
          `/api/v1/projects/${projectA._id}/members`,
          { email: "outsider@tenant-b.test", role: "member" },
        ],
        [
          "put",
          `/api/v1/projects/${projectA._id}/members/${member._id}`,
          { newRole: "admin" },
        ],
        ["delete", `/api/v1/projects/${projectA._id}/members/${admin._id}`],
        ["delete", `/api/v1/tasks/${projectA._id}/t/${taskA._id}`],
        ["post", `/api/v1/notes/${projectA._id}`, { content: "Blocked" }],
        [
          "put",
          `/api/v1/notes/${projectA._id}/n/${noteA._id}`,
          { content: "Blocked" },
        ],
        ["delete", `/api/v1/notes/${projectA._id}/n/${noteA._id}`],
      ];

      for (const [method, url, body] of memberForbidden) {
        const req = request(app)
          [method](url)
          .set("Authorization", `Bearer ${memberToken}`);
        if (body) req.send(body);
        const res = await req;
        expect(res.status, `member ${method.toUpperCase()} ${url}`).toBe(403);
      }

      // Member MAY create/edit/transition issues and create/update/delete subtasks (Jira contributor model)
      const memberCreateTask = await request(app)
        .post(`/api/v1/tasks/${projectA._id}`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({ title: "Member Created Issue", issueType: "bug", priority: "high" });
      expect(memberCreateTask.status).toBe(201);

      const memberUpdateTask = await request(app)
        .put(`/api/v1/tasks/${projectA._id}/t/${memberCreateTask.body.data._id}`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({ status: "in_progress" });
      expect(memberUpdateTask.status).toBe(200);
      expect(memberUpdateTask.body.data.status).toBe("in_progress");

      const memberCreateSub = await request(app)
        .post(`/api/v1/tasks/${projectA._id}/t/${taskA._id}/subtasks`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({ title: "Member SubTask" });
      expect(memberCreateSub.status).toBe(201);

      const toggleRes = await request(app)
        .put(`/api/v1/tasks/${projectA._id}/st/${memberCreateSub.body.data._id}`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({ title: "Member Renamed SubTask", isCompleted: true });
      expect(toggleRes.status).toBe(200);
      expect(toggleRes.body.data.isCompleted).toBe(true);

      const memberDelSub = await request(app)
        .delete(`/api/v1/tasks/${projectA._id}/st/${memberCreateSub.body.data._id}`)
        .set("Authorization", `Bearer ${memberToken}`);
      expect(memberDelSub.status).toBe(200);

      // project_admin is forbidden (403) from admin-only project, workflow, member, and note writes
      const paForbidden = [
        ["put", `/api/v1/projects/${projectA._id}`, { name: "PA Edit" }],
        ["delete", `/api/v1/projects/${projectA._id}`],
        [
          "put",
          `/api/v1/projects/${projectA._id}/workflow`,
          {
            workflowColumns: [
              { id: "todo", name: "To Do", category: "todo" },
              { id: "done", name: "Done", category: "done" },
            ],
          },
        ],
        [
          "post",
          `/api/v1/projects/${projectA._id}/members`,
          { email: "outsider@tenant-b.test", role: "member" },
        ],
        [
          "put",
          `/api/v1/projects/${projectA._id}/members/${member._id}`,
          { newRole: "admin" },
        ],
        ["delete", `/api/v1/projects/${projectA._id}/members/${member._id}`],
        ["post", `/api/v1/notes/${projectA._id}`, { content: "PA Note" }],
        [
          "put",
          `/api/v1/notes/${projectA._id}/n/${noteA._id}`,
          { content: "PA Note Edit" },
        ],
        ["delete", `/api/v1/notes/${projectA._id}/n/${noteA._id}`],
      ];

      for (const [method, url, body] of paForbidden) {
        const req = request(app)
          [method](url)
          .set("Authorization", `Bearer ${projectAdminToken}`);
        if (body) req.send(body);
        const res = await req;
        expect(res.status, `project_admin ${method.toUpperCase()} ${url}`).toBe(
          403
        );
      }

      // Last remaining admin cannot be demoted (PUT or POST upsert) or deleted (400)
      const demoteLastPut = await request(app)
        .put(`/api/v1/projects/${projectA._id}/members/${admin._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ newRole: "project_admin" });
      expect(demoteLastPut.status).toBe(400);

      const demoteLastPost = await request(app)
        .post(`/api/v1/projects/${projectA._id}/members`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ email: "admin@tenant-a.test", role: "member" });
      expect(demoteLastPost.status).toBe(409);

      const removeLast = await request(app)
        .delete(`/api/v1/projects/${projectA._id}/members/${admin._id}`)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(removeLast.status).toBe(400);

      // Invalid roles / statuses / ObjectIds are rejected with 400 or 422
      const badRolePost = await request(app)
        .post(`/api/v1/projects/${projectA._id}/members`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ email: "outsider@tenant-b.test", role: "superadmin" });
      expect(badRolePost.status).toBe(422);

      const badRolePut = await request(app)
        .put(`/api/v1/projects/${projectA._id}/members/${member._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ newRole: "superadmin" });
      expect(badRolePut.status).toBe(422);

      const badTaskId = await request(app)
        .get(`/api/v1/tasks/${projectA._id}/t/not-an-id`)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(badTaskId.status).toBe(400);
    });

    it("prevents mass-assignment of privileged or server-owned fields in req.body", async () => {
      const { user: caller, token: callerToken } = await createVerifiedUser({
        email: "caller@example.com",
        username: "caller1",
      });
      const { user: victim } = await createVerifiedUser({
        email: "victim@example.com",
        username: "victim1",
      });

      // 1. registerUser ignores isEmailVerified: true, refreshToken, forgotPasswordToken
      const regRes = await request(app).post("/api/v1/auth/register").send({
        email: "massassign@example.com",
        username: "massassign",
        password: "Password123",
        isEmailVerified: true,
        refreshToken: "forged-refresh",
        forgotPasswordToken: "forged-reset",
        role: "admin",
      });
      expect(regRes.status).toBe(201);
      expect(regRes.body.data.user.isEmailVerified).toBe(false);
      const createdUser = await User.findOne({ username: "massassign" });
      expect(createdUser.isEmailVerified).toBe(false);
      expect(createdUser.refreshToken).toBeUndefined();
      expect(createdUser.forgotPasswordToken).toBeUndefined();

      // 2. createProject ignores createdBy and _id
      const forgedId = new mongoose.Types.ObjectId().toString();
      const projRes = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${callerToken}`)
        .send({
          _id: forgedId,
          name: "Filtered Project",
          createdBy: victim._id.toString(),
          role: "member",
        });
      expect(projRes.status).toBe(201);
      expect(projRes.body.data._id).not.toBe(forgedId);
      expect(projRes.body.data.createdBy).toBe(caller._id.toString());
      const projectId = projRes.body.data._id;

      // 3. createTask ignores assignedBy, project, attachments in req.body
      const taskRes = await request(app)
        .post(`/api/v1/tasks/${projectId}`)
        .set("Authorization", `Bearer ${callerToken}`)
        .send({
          title: "Filtered Task",
          assignedBy: victim._id.toString(),
          project: forgedId,
          attachments: [{ url: "/etc/passwd", mimetype: "text/plain", size: 1 }],
        });
      expect(taskRes.status).toBe(201);
      expect(taskRes.body.data.assignedBy).toBe(caller._id.toString());
      expect(taskRes.body.data.project).toBe(projectId);
      expect(taskRes.body.data.attachments).toEqual([]);
      const taskId = taskRes.body.data._id;

      // 4. createSubTask ignores isCompleted: true, createdBy, task
      const subRes = await request(app)
        .post(`/api/v1/tasks/${projectId}/t/${taskId}/subtasks`)
        .set("Authorization", `Bearer ${callerToken}`)
        .send({
          title: "Filtered SubTask",
          isCompleted: true,
          createdBy: victim._id.toString(),
          task: forgedId,
        });
      expect(subRes.status).toBe(201);
      expect(subRes.body.data.isCompleted).toBe(false);
      expect(subRes.body.data.createdBy).toBe(caller._id.toString());
      expect(subRes.body.data.task).toBe(taskId);

      // 5. createNote ignores createdBy and project
      const noteRes = await request(app)
        .post(`/api/v1/notes/${projectId}`)
        .set("Authorization", `Bearer ${callerToken}`)
        .send({
          content: "Filtered Note",
          createdBy: victim._id.toString(),
          project: forgedId,
        });
      expect(noteRes.status).toBe(201);
      expect(noteRes.body.data.createdBy._id).toBe(caller._id.toString());
      expect(noteRes.body.data.project).toBe(projectId);
    });
  });

  describe("3. Rate-limiter coverage & trust proxy anti-spoofing", () => {
    it("enforces 429 on auth and API rate limiters and prevents X-Forwarded-For spoofing when trust proxy is false", async () => {
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const rateApp = express();
      rateApp.set("trust proxy", false);
      rateApp.use(
        "/api/v1",
        createApiRateLimiter({ limit: 2, windowMs: 60_000 })
      );
      rateApp.use(
        "/api/v1/auth",
        createAuthRateLimiter({ limit: 2, windowMs: 60_000 })
      );
      rateApp.post("/api/v1/auth/login", (_req, res) =>
        res.status(200).json({ ok: true })
      );
      rateApp.get("/api/v1/projects", (_req, res) =>
        res.status(200).json({ ok: true })
      );
      rateApp.get("/api/v1/healthcheck", (_req, res) =>
        res.status(200).json({ ok: true })
      );
      rateApp.use(errorHandler);

      // Spoofing X-Forwarded-For does NOT bypass authLimiter when trust proxy is false
      const auth1 = await request(rateApp)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", "198.51.100.1");
      const auth2 = await request(rateApp)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", "198.51.100.2");
      const auth3 = await request(rateApp)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", "198.51.100.3");
      expect(auth1.status).toBe(200);
      expect(auth2.status).toBe(200);
      expect(auth3.status).toBe(429);
      expect(
        errSpy.mock.calls.some(([arg]) =>
          String(arg?.code || arg).includes("ERR_ERL_UNEXPECTED_X_FORWARDED_FOR")
        )
      ).toBe(true);

      // API limiter skips /healthcheck and /auth, enforces 429 on /projects
      const h1 = await request(rateApp).get("/api/v1/healthcheck");
      const h2 = await request(rateApp).get("/api/v1/healthcheck");
      const h3 = await request(rateApp).get("/api/v1/healthcheck");
      expect([h1.status, h2.status, h3.status]).toEqual([200, 200, 200]);

      const p1 = await request(rateApp).get("/api/v1/projects");
      const p2 = await request(rateApp).get("/api/v1/projects");
      const p3 = await request(rateApp).get("/api/v1/projects");
      expect(p1.status).toBe(200);
      expect(p2.status).toBe(200);
      expect(p3.status).toBe(429);
    });

    it("enforces sensitive IP (10) & account (5) limiters on /login and default 30-request authLimiter cap on /register", async () => {
      // 1. Account limiter caps repeated attempts on one account at 5
      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "bruteforce-target@example.com", password: "Password123" });
        expect(res.status).toBe(401);
      }
      const accountThrottled = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "bruteforce-target@example.com", password: "Password123" });
      expect(accountThrottled.status).toBe(429);

      // 2. Sensitive IP limiter caps distinct invalid logins at 10 per IP
      for (let i = 0; i < 4; i++) {
        const res = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: `other-${i}@example.com`, password: "Password123" });
        expect(res.status).toBe(401);
      }
      const ipSensitiveThrottled = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "other-99@example.com", password: "Password123" });
      expect(ipSensitiveThrottled.status).toBe(429);

      // 3. authLimiter caps remaining requests across /api/v1/auth at 30 total (20 more -> 30 total)
      for (let i = 0; i < 19; i++) {
        const res = await request(app).post("/api/v1/auth/register").send({});
        expect(res.status).toBe(422);
      }

      const throttled = await request(app).post("/api/v1/auth/register").send({});
      expect(throttled.status).toBe(429);
      expect(throttled.headers["retry-after"]).toBeDefined();
      expect(throttled.body.message).toBe(
        "Too many authentication attempts. Please try again later."
      );
    });
  });

  describe("4. Hardened Security Controls (Verified Strict Rejections)", () => {
    it("revokes accessToken immediately (401) after logout, change-password, and reset-password", async () => {
      const smtp = await startTestSmtpServer();
      process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
      process.env.MAILTRAP_SMTP_PORT = String(smtp.port);
      process.env.MAILTRAP_SMTP_USER = "test-user";
      process.env.MAILTRAP_SMTP_PASS = "test-pass";
      process.env.FORGOT_PASSWORD_REDIRECT_URL =
        "http://localhost:5173/reset-password";

      try {
        await createVerifiedUser({
          email: "gap-session@example.com",
          username: "gapsession",
        });

        // 1. After logout, prior Bearer accessToken is immediately rejected (401)
        const login1 = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "gap-session@example.com", password: "Password123" });
        const acc1 = login1.body.data.accessToken;

        await request(app)
          .post("/api/v1/auth/logout")
          .set("Authorization", `Bearer ${acc1}`)
          .expect(200);

        const postLogoutRes = await request(app)
          .get("/api/v1/auth/current-user")
          .set("Authorization", `Bearer ${acc1}`);
        expect(postLogoutRes.status).toBe(401);

        // 2. After change-password, auth cookies are cleared AND prior accessToken returns 401
        const login2 = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "gap-session@example.com", password: "Password123" });
        const acc2 = login2.body.data.accessToken;

        const changeRes = await request(app)
          .post("/api/v1/auth/change-password")
          .set("Authorization", `Bearer ${acc2}`)
          .send({ oldPassword: "Password123", newPassword: "Password456" });
        expect(changeRes.status).toBe(200);
        expect(Array.isArray(changeRes.headers["set-cookie"])).toBe(true);
        expect(
          changeRes.headers["set-cookie"].some((c) => c.startsWith("accessToken=;"))
        ).toBe(true);
        expect(
          changeRes.headers["set-cookie"].some((c) => c.startsWith("refreshToken=;"))
        ).toBe(true);

        const postChangeRes = await request(app)
          .get("/api/v1/projects")
          .set("Authorization", `Bearer ${acc2}`);
        expect(postChangeRes.status).toBe(401);

        // 3. After reset-password, auth cookies are cleared AND prior accessToken returns 401
        const login3 = await request(app)
          .post("/api/v1/auth/login")
          .send({ email: "gap-session@example.com", password: "Password456" });
        const acc3 = login3.body.data.accessToken;

        await request(app)
          .post("/api/v1/auth/forgot-password")
          .send({ email: "gap-session@example.com" });
        const resetToken = smtp.messages[0].decoded.match(
          /reset-password\/([a-f0-9]{40})/
        )[1];

        const resetRes = await request(app)
          .post(`/api/v1/auth/reset-password/${resetToken}`)
          .send({ newPassword: "Password789" });
        expect(resetRes.status).toBe(200);
        expect(Array.isArray(resetRes.headers["set-cookie"])).toBe(true);

        const postResetRes = await request(app)
          .get("/api/v1/auth/current-user")
          .set("Authorization", `Bearer ${acc3}`);
        expect(postResetRes.status).toBe(401);
      } finally {
        await smtp.close();
      }
    });

    it("rejects createTask and updateTask assignment to non-member users (400) without leaking external PII", async () => {
      const { adminToken, outsider, projectA, taskA } =
        await createProjectWithRoles();
      const { user: secondOutsider } = await createVerifiedUser({
        email: "private-ext@othercorp.test",
        username: "private_ext",
      });

      const createRes = await request(app)
        .post(`/api/v1/tasks/${projectA._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          title: "Cross-tenant assignedTo probe",
          assignedTo: outsider._id.toString(),
        });
      expect(createRes.status).toBe(400);
      expect(createRes.body.message).toContain("member of this project");

      const updateRes = await request(app)
        .put(`/api/v1/tasks/${projectA._id}/t/${taskA._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ assignedTo: secondOutsider._id.toString() });
      expect(updateRes.status).toBe(400);
      expect(updateRes.body.message).toContain("member of this project");
    });

    it("prevents Host header injection in verification and reset emails when redirect env vars are unset", async () => {
      const smtp = await startTestSmtpServer();
      process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
      process.env.MAILTRAP_SMTP_PORT = String(smtp.port);
      process.env.MAILTRAP_SMTP_USER = "test-user";
      process.env.MAILTRAP_SMTP_PASS = "test-pass";
      delete process.env.EMAIL_VERIFICATION_REDIRECT_URL;
      delete process.env.FORGOT_PASSWORD_REDIRECT_URL;

      try {
        const regRes = await request(app)
          .post("/api/v1/auth/register")
          .set("Host", "evil.attacker.example")
          .send({
            email: "hostinject@example.com",
            username: "hostinject",
            password: "Password123",
          });
        expect(regRes.status).toBe(201);
        expect(smtp.messages[0].decoded).not.toContain("evil.attacker.example");
        expect(smtp.messages[0].decoded).toContain(
          "http://localhost:5173/verify-email/"
        );

        const forgotRes = await request(app)
          .post("/api/v1/auth/forgot-password")
          .set("Host", "evil.attacker.example")
          .send({ email: "hostinject@example.com" });
        expect(forgotRes.status).toBe(200);
        expect(smtp.messages[1].decoded).not.toContain("evil.attacker.example");
        expect(smtp.messages[1].decoded).toContain(
          "http://localhost:5173/reset-password/"
        );
      } finally {
        await smtp.close();
      }
    });

    it("enforces HS256/iss/aud/tokenType on JWT verification and rejects raw Authorization tokens without Bearer prefix", async () => {
      const { user } = await createVerifiedUser({
        email: "jwtalg@example.com",
        username: "jwtalg",
      });

      const hs512Token = jwt.sign(
        {
          _id: user._id.toString(),
          tokenVersion: 0,
          tokenType: "access",
        },
        process.env.ACCESS_TOKEN_SECRET,
        {
          algorithm: "HS512",
          expiresIn: "1h",
          issuer: "project-camp-api",
          audience: "project-camp-client",
        }
      );
      const hs512Res = await request(app)
        .get("/api/v1/auth/current-user")
        .set("Authorization", `Bearer ${hs512Token}`);
      expect(hs512Res.status).toBe(401);

      const wrongAudToken = jwt.sign(
        {
          _id: user._id.toString(),
          tokenVersion: 0,
          tokenType: "access",
        },
        process.env.ACCESS_TOKEN_SECRET,
        {
          algorithm: "HS256",
          expiresIn: "1h",
          issuer: "project-camp-api",
          audience: "evil-client",
        }
      );
      const wrongAudRes = await request(app)
        .get("/api/v1/auth/current-user")
        .set("Authorization", `Bearer ${wrongAudToken}`);
      expect(wrongAudRes.status).toBe(401);

      const rawHeaderRes = await request(app)
        .get("/api/v1/auth/current-user")
        .set("Authorization", user.generateAccessToken());
      expect(rawHeaderRes.status).toBe(401);
    });

    it("validates resend-email-verification, blocks unverified refresh tokens (403), and returns uniform anti-enumeration responses", async () => {
      const { user: unverified } = await createVerifiedUser({
        email: "unverified-refresh@example.com",
        username: "unverifiedref",
        isEmailVerified: false,
      });
      await createVerifiedUser({
        email: "verified-enum@example.com",
        username: "verifiedenum",
        isEmailVerified: true,
      });

      // 1. resend-email-verification enforces express-validator (422) and hides verified/unknown state (200)
      const invalidEmailResend = await request(app)
        .post("/api/v1/auth/resend-email-verification")
        .send({ email: "not-a-valid-email" });
      expect(invalidEmailResend.status).toBe(422);

      const alreadyVerifiedResend = await request(app)
        .post("/api/v1/auth/resend-email-verification")
        .send({ email: "verified-enum@example.com" });
      expect(alreadyVerifiedResend.status).toBe(200);

      // 2. loginUser (401) & forgotPasswordRequest (200) avoid account existence disclosure
      const missingUserLogin = await request(app)
        .post("/api/v1/auth/login")
        .send({ email: "nobody@example.com", password: "Password123" });
      expect(missingUserLogin.status).toBe(401);

      const missingUserForgot = await request(app)
        .post("/api/v1/auth/forgot-password")
        .send({ email: "nobody@example.com" });
      expect(missingUserForgot.status).toBe(200);

      // 3. refreshAccessToken rejects unverified accounts (403)
      const seededRefresh = unverified.generateRefreshToken();
      unverified.refreshToken = crypto
        .createHash("sha256")
        .update(seededRefresh)
        .digest("hex");
      await unverified.save({ validateBeforeSave: false });

      const refreshUnverified = await request(app)
        .post("/api/v1/auth/refresh-token")
        .send({ refreshToken: seededRefresh });
      expect(refreshUnverified.status).toBe(403);
    });

    it("applies case-insensitive apiLimiter.skip on /AUTH while documenting deferred L-01 attachment oracle", async () => {
      const { outsiderToken, projectA } = await createProjectWithRoles();
      const nonExistentProjectId = new mongoose.Types.ObjectId().toString();

      // Deferred Low (L-01): non-existent project -> 404 vs non-member existing project -> 403
      const missingProjAtt = await request(app)
        .get(`/api/v1/tasks/${nonExistentProjectId}/attachments/probe.txt`)
        .set("Authorization", `Bearer ${outsiderToken}`);
      expect(missingProjAtt.status).toBe(404);

      const existingProjAtt = await request(app)
        .get(`/api/v1/tasks/${projectA._id}/attachments/probe.txt`)
        .set("Authorization", `Bearer ${outsiderToken}`);
      expect(existingProjAtt.status).toBe(403);

      // Case-insensitive apiLimiter.skip allows /api/v1/AUTH/login to skip general apiLimiter
      const caseApp = express();
      caseApp.use(
        "/api/v1",
        createApiRateLimiter({ limit: 1, windowMs: 60_000 })
      );
      caseApp.use("/api/v1/auth", (_req, res) =>
        res.status(200).json({ ok: true })
      );
      caseApp.use(errorHandler);

      const lower1 = await request(caseApp).post("/api/v1/auth/login");
      const lower2 = await request(caseApp).post("/api/v1/auth/login");
      expect(lower1.status).toBe(200);
      expect(lower2.status).toBe(200);

      const upper1 = await request(caseApp).post("/api/v1/AUTH/login");
      const upper2 = await request(caseApp).post("/api/v1/AUTH/login");
      expect(upper1.status).toBe(200);
      expect(upper2.status).toBe(200);
    });

    it("rejects TRUST_PROXY=true at config load and blocks X-Forwarded-For rate-limit spoofing", async () => {
      for (const modelName of Object.keys(mongoose.models)) {
        mongoose.deleteModel(modelName);
      }
      vi.resetModules();
      process.env.TRUST_PROXY = "true";

      await expect(import("../../src/app.js")).rejects.toThrow(/TRUST_PROXY/);

      for (const modelName of Object.keys(mongoose.models)) {
        mongoose.deleteModel(modelName);
      }
      vi.resetModules();
      process.env.TRUST_PROXY = "false";
      process.env.AUTH_RATE_LIMIT_MAX = "2";
      process.env.AUTH_RATE_LIMIT_WINDOW_MS = "60000";

      const { default: proxyApp } = await import("../../src/app.js");

      const first = await request(proxyApp)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", "203.0.113.1")
        .send({ email: "nobody@example.com", password: "Password123" });
      const second = await request(proxyApp)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", "203.0.113.2")
        .send({ email: "nobody@example.com", password: "Password123" });
      const third = await request(proxyApp)
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", "203.0.113.3")
        .send({ email: "nobody@example.com", password: "Password123" });

      expect(first.status).toBe(401);
      expect(second.status).toBe(401);
      expect(third.status).toBe(429);
    });
  });
});
