import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { User } from "../../src/models/user.models.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { Task } from "../../src/models/task.models.js";
import { SubTask } from "../../src/models/subtask.models.js";
import { ProjectNote } from "../../src/models/note.models.js";
import {
  clearMongoCollections,
  startMemoryMongo,
  startTestSmtpServer,
  stopMemoryMongo,
} from "./helpers.js";

describe("MongoDB persistence, indexes, $lookup aggregations, cascade deletes, and SMTP auth", () => {
  let mongo;
  let smtp;

  beforeAll(async () => {
    const started = await startMemoryMongo();
    mongo = started.mongo;
    smtp = await startTestSmtpServer();
  });

  beforeEach(async () => {
    await clearMongoCollections();
    smtp.clear();
    process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
    process.env.MAILTRAP_SMTP_PORT = String(smtp.port);
    process.env.MAILTRAP_SMTP_USER = "test-user";
    process.env.MAILTRAP_SMTP_PASS = "test-pass";
    process.env.MAIL_FROM = "ci@projectcamp.local";
    process.env.EMAIL_VERIFICATION_REDIRECT_URL =
      "http://localhost:5173/verify-email";
    process.env.FORGOT_PASSWORD_REDIRECT_URL =
      "http://localhost:5173/reset-password";
  });

  afterAll(async () => {
    await smtp.close();
    await stopMemoryMongo(mongo);
  });

  it("completes full auth lifecycle against real MongoDB and real SMTP server", async () => {
    // 1. Register user -> pre-save hashes password & sends verification link over real SMTP
    const regRes = await request(app).post("/api/v1/auth/register").send({
      email: "Ananya@Example.com",
      username: "ananya",
      fullName: "Ananya Rao",
      password: "Password123",
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.isEmailVerified).toBe(false);
    expect(regRes.body.data.user.password).toBeUndefined();

    const dbUser = await User.findOne({ username: "ananya" });
    expect(dbUser.email).toBe("ananya@example.com");
    expect(dbUser.password).not.toBe("Password123");
    await expect(dbUser.isPasswordCorrect("Password123")).resolves.toBe(true);

    // Real SMTP captured email contains verification token URL
    expect(smtp.messages).toHaveLength(1);
    const verifyMatch = smtp.messages[0].decoded.match(
      /verify-email\/([a-f0-9]{40})/
    );
    expect(verifyMatch).not.toBeNull();
    const verifyToken = verifyMatch[1];

    // Duplicate registration hits 409
    const dupRes = await request(app).post("/api/v1/auth/register").send({
      email: "ananya@example.com",
      username: "ananya2",
      password: "Password123",
    });
    expect(dupRes.status).toBe(409);

    // 2. Verify email using real token from SMTP email
    const verifyRes = await request(app).get(
      `/api/v1/auth/verify-email/${verifyToken}`
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.isEmailVerified).toBe(true);

    const verifiedUser = await User.findById(dbUser._id);
    expect(verifiedUser.isEmailVerified).toBe(true);
    expect(verifiedUser.emailVerificationToken).toBeUndefined();

    // Token reuse fails with 400
    const replayVerify = await request(app).get(
      `/api/v1/auth/verify-email/${verifyToken}`
    );
    expect(replayVerify.status).toBe(400);

    // 3. Login + refresh token rotation + stale refresh token rejection
    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: "ananya@example.com",
      password: "Password123",
    });
    expect(loginRes.status).toBe(200);
    const { accessToken, refreshToken: initialRefresh } = loginRes.body.data;

    // Resend verification returns 409 because already verified
    const resendRes = await request(app)
      .post("/api/v1/auth/resend-email-verification")
      .set("Authorization", `Bearer ${accessToken}`);
    expect(resendRes.status).toBe(409);

    // Wait >1s so JWT `iat` advances by at least 1 second (no jti claim on refresh tokens)
    await new Promise((r) => setTimeout(r, 1100));

    const refreshRes = await request(app)
      .post("/api/v1/auth/refresh-token")
      .send({ refreshToken: initialRefresh });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.refreshToken).toBeDefined();
    expect(refreshRes.body.data.refreshToken).not.toBe(initialRefresh);

    // Reusing initialRefresh after rotation is rejected (401)
    const staleRefreshRes = await request(app)
      .post("/api/v1/auth/refresh-token")
      .send({ refreshToken: initialRefresh });
    expect(staleRefreshRes.status).toBe(401);

    // 4. Forgot password -> SMTP capture -> Reset password -> Login with new password
    const forgotRes = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "ananya@example.com" });
    expect(forgotRes.status).toBe(200);
    expect(smtp.messages).toHaveLength(2);

    const resetMatch = smtp.messages[1].decoded.match(
      /reset-password\/([a-f0-9]{40})/
    );
    expect(resetMatch).not.toBeNull();
    const resetToken = resetMatch[1];

    const resetRes = await request(app)
      .post(`/api/v1/auth/reset-password/${resetToken}`)
      .send({ newPassword: "NewPassword456" });
    expect(resetRes.status).toBe(200);

    const oldPassLogin = await request(app).post("/api/v1/auth/login").send({
      username: "ananya",
      password: "Password123",
    });
    expect(oldPassLogin.status).toBe(401);

    const newPassLogin = await request(app).post("/api/v1/auth/login").send({
      username: "ananya",
      password: "NewPassword456",
    });
    expect(newPassLogin.status).toBe(200);
  });

  it("enforces ProjectMember compound unique index and upserts roles cleanly", async () => {
    await ProjectMember.syncIndexes();
    const user = await User.create({
      email: "member1@example.com",
      username: "member1",
      password: "Password123",
    });
    const project = await Project.create({
      name: "Index Project",
      createdBy: user._id,
    });
    const project2 = await Project.create({
      name: "Second Index Project",
      createdBy: user._id,
    });

    await ProjectMember.create({
      user: user._id,
      project: project._id,
      role: "admin",
    });

    // Duplicate (user, project) triggers MongoDB 11000 unique index violation
    await expect(
      ProjectMember.create({
        user: user._id,
        project: project._id,
        role: "member",
      })
    ).rejects.toMatchObject({ code: 11000 });

    // Same user in different project succeeds
    await expect(
      ProjectMember.create({
        user: user._id,
        project: project2._id,
        role: "member",
      })
    ).resolves.toBeDefined();
  });

  it("executes real $lookup aggregations for projects, members, and nested task/subtasks and supports unassigning", async () => {
    const admin = await User.create({
      email: "admin@example.com",
      username: "admin",
      fullName: "Admin User",
      password: "Password123",
    });
    const projectAdmin = await User.create({
      email: "pa@example.com",
      username: "pa_user",
      fullName: "PA User",
      password: "Password123",
    });
    const member = await User.create({
      email: "mem@example.com",
      username: "member",
      fullName: "Member User",
      password: "Password123",
    });

    const adminToken = admin.generateAccessToken();
    const paToken = projectAdmin.generateAccessToken();
    const memberToken = member.generateAccessToken();

    // Create project A + invite pa & member
    const createProjRes = await request(app)
      .post("/api/v1/projects/")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Core Platform", description: "Main API" });
    expect(createProjRes.status).toBe(201);
    const projectId = createProjRes.body.data._id;

    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: "pa@example.com", role: "project_admin" });

    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: "mem@example.com", role: "member" });

    // Create task & subtask
    const createTaskRes = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${paToken}`)
      .send({
        title: "Verify aggregation pipeline",
        description: "Test nested $lookup",
        assignedTo: member._id.toString(),
        status: "in_progress",
      });
    expect(createTaskRes.status).toBe(201);
    const taskId = createTaskRes.body.data._id;

    const createSubRes = await request(app)
      .post(`/api/v1/tasks/${projectId}/t/${taskId}/subtasks`)
      .set("Authorization", `Bearer ${paToken}`)
      .send({ title: "Check createdBy lookup" });
    expect(createSubRes.status).toBe(201);
    const subTaskId = createSubRes.body.data._id;

    // 1. GET /projects aggregates member count and project-scoped role
    const projectsRes = await request(app)
      .get("/api/v1/projects/")
      .set("Authorization", `Bearer ${memberToken}`);
    expect(projectsRes.status).toBe(200);
    expect(projectsRes.body.data).toHaveLength(1);
    expect(projectsRes.body.data[0]).toMatchObject({
      role: "member",
      project: {
        _id: projectId,
        name: "Core Platform",
        members: 3,
      },
    });

    // 2. GET /projects/:projectId/members strips sensitive user fields via $lookup pipeline
    const membersRes = await request(app)
      .get(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(membersRes.status).toBe(200);
    expect(membersRes.body.data).toHaveLength(3);
    for (const entry of membersRes.body.data) {
      expect(entry.user.password).toBeUndefined();
      expect(entry.user.refreshToken).toBeUndefined();
      expect(entry.user.username).toBeDefined();
    }

    // 3. GET /tasks/:projectId/t/:taskId populates assignedTo, assignedBy, subtasks & subtasks.createdBy
    const detailRes = await request(app)
      .get(`/api/v1/tasks/${projectId}/t/${taskId}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.assignedTo.username).toBe("member");
    expect(detailRes.body.data.assignedBy.username).toBe("pa_user");
    expect(detailRes.body.data.subtasks).toHaveLength(1);
    expect(detailRes.body.data.subtasks[0].createdBy.username).toBe("pa_user");

    // 4. Member can toggle isCompleted, forbidden from renaming title (403)
    const toggleRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/st/${subTaskId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ isCompleted: true });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.data.isCompleted).toBe(true);

    const renameForbidden = await request(app)
      .put(`/api/v1/tasks/${projectId}/st/${subTaskId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ title: "Hijacked" });
    expect(renameForbidden.status).toBe(403);

    // 5. Unassign task by sending assignedTo: "" (real validator + controller + Mongoose check)
    const unassignRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${taskId}`)
      .set("Authorization", `Bearer ${paToken}`)
      .send({ title: "Verify aggregation pipeline", assignedTo: "" });
    expect(unassignRes.status).toBe(200);

    const reloadedTask = await Task.findById(taskId);
    expect(reloadedTask.assignedTo).toBeUndefined();
  });

  it("performs real cascade deletions when deleting a task or an entire project while preserving other projects", async () => {
    const admin = await User.create({
      email: "owner@example.com",
      username: "owner",
      password: "Password123",
    });
    const token = admin.generateAccessToken();

    const p1 = (
      await request(app)
        .post("/api/v1/projects/")
        .set("Authorization", `Bearer ${token}`)
        .send({ name: "Doomed Project" })
    ).body.data;
    const p2 = (
      await request(app)
        .post("/api/v1/projects/")
        .set("Authorization", `Bearer ${token}`)
        .send({ name: "Surviving Project" })
    ).body.data;

    // Task 1 deleted individually -> cascades its subtasks
    const t1 = (
      await request(app)
        .post(`/api/v1/tasks/${p1._id}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ title: "Delete me" })
    ).body.data;
    await request(app)
      .post(`/api/v1/tasks/${p1._id}/t/${t1._id}/subtasks`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Child of t1" });

    // Task 2 + subtask + note stay until project deletion
    const t2 = (
      await request(app)
        .post(`/api/v1/tasks/${p1._id}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ title: "Remaining task" })
    ).body.data;
    await request(app)
      .post(`/api/v1/tasks/${p1._id}/t/${t2._id}/subtasks`)
      .set("Authorization", `Bearer ${token}`)
      .send({ title: "Child of t2" });
    await request(app)
      .post(`/api/v1/notes/${p1._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Doomed note" });

    // Sibling project data
    const p2Task = (
      await request(app)
        .post(`/api/v1/tasks/${p2._id}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ title: "Keep me" })
    ).body.data;
    await request(app)
      .post(`/api/v1/notes/${p2._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ content: "Surviving note" });

    // Delete single task cascades its subtasks only
    const delTaskRes = await request(app)
      .delete(`/api/v1/tasks/${p1._id}/t/${t1._id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(delTaskRes.status).toBe(200);
    expect(await SubTask.find({ task: t1._id })).toHaveLength(0);
    expect(await SubTask.find({ task: t2._id })).toHaveLength(1);

    // Delete project cascades members, remaining tasks, remaining subtasks, and notes
    const delProjRes = await request(app)
      .delete(`/api/v1/projects/${p1._id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(delProjRes.status).toBe(200);

    expect(await Project.findById(p1._id)).toBeNull();
    expect(await ProjectMember.find({ project: p1._id })).toHaveLength(0);
    expect(await Task.find({ project: p1._id })).toHaveLength(0);
    expect(await SubTask.find({ task: t2._id })).toHaveLength(0);
    expect(await ProjectNote.find({ project: p1._id })).toHaveLength(0);

    // Sibling project remains intact
    expect(await Project.findById(p2._id)).not.toBeNull();
    expect(await ProjectMember.find({ project: p2._id })).toHaveLength(1);
    expect(await Task.findById(p2Task._id)).not.toBeNull();
    expect(await ProjectNote.find({ project: p2._id })).toHaveLength(1);
  });
});
