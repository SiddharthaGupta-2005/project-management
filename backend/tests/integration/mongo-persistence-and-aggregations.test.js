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

    // 4. Member can toggle isCompleted and update subtask title (Jira contributor model)
    const toggleRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/st/${subTaskId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ isCompleted: true });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.data.isCompleted).toBe(true);

    const renameRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/st/${subTaskId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ title: "Member Updated Subtask" });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.title).toBe("Member Updated Subtask");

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

  it("allows identical project names across different users (201) while rejecting same-owner duplicates (409)", async () => {
    await Project.syncIndexes();

    const alice = await User.create({
      email: "alice@example.com",
      username: "alice",
      password: "Password123",
      isEmailVerified: true,
    });
    const bob = await User.create({
      email: "bob@example.com",
      username: "bob",
      password: "Password123",
      isEmailVerified: true,
    });

    const aliceToken = alice.generateAccessToken();
    const bobToken = bob.generateAccessToken();

    const aliceCreate = await request(app)
      .post("/api/v1/projects/")
      .set("Authorization", `Bearer ${aliceToken}`)
      .send({ name: "Marketing", description: "Alice workspace" });
    expect(aliceCreate.status).toBe(201);

    const bobCreate = await request(app)
      .post("/api/v1/projects/")
      .set("Authorization", `Bearer ${bobToken}`)
      .send({ name: "Marketing", description: "Bob workspace" });
    expect(bobCreate.status).toBe(201);

    const aliceDuplicate = await request(app)
      .post("/api/v1/projects/")
      .set("Authorization", `Bearer ${aliceToken}`)
      .send({ name: "Marketing", description: "Duplicate" });
    expect(aliceDuplicate.status).toBe(409);
  });

  it("protects the last remaining project admin from demotion/removal (400) and clears assignedTo when removing a member", async () => {
    const admin1 = await User.create({
      email: "admin1@example.com",
      username: "admin1",
      password: "Password123",
      isEmailVerified: true,
    });
    const admin2 = await User.create({
      email: "admin2@example.com",
      username: "admin2",
      password: "Password123",
      isEmailVerified: true,
    });
    const member = await User.create({
      email: "worker@example.com",
      username: "worker",
      password: "Password123",
      isEmailVerified: true,
    });

    const admin1Token = admin1.generateAccessToken();
    const admin2Token = admin2.generateAccessToken();

    const project = (
      await request(app)
        .post("/api/v1/projects/")
        .set("Authorization", `Bearer ${admin1Token}`)
        .send({ name: "RBAC Guard Project" })
    ).body.data;

    await request(app)
      .post(`/api/v1/projects/${project._id}/members`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .send({ email: "worker@example.com", role: "member" });

    // Last admin cannot be demoted or removed
    const demoteLast = await request(app)
      .put(`/api/v1/projects/${project._id}/members/${admin1._id}`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .send({ newRole: "member" });
    expect(demoteLast.status).toBe(400);

    const removeLast = await request(app)
      .delete(`/api/v1/projects/${project._id}/members/${admin1._id}`)
      .set("Authorization", `Bearer ${admin1Token}`);
    expect(removeLast.status).toBe(400);

    // Regression: addMemberToProject must reject duplicate/existing members (409) instead of overwriting role
    const demoteViaAddMember = await request(app)
      .post(`/api/v1/projects/${project._id}/members`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .send({ email: "admin1@example.com", role: "member" });
    expect(demoteViaAddMember.status).toBe(409);
    expect(
      (
        await ProjectMember.findOne({
          project: project._id,
          user: admin1._id,
        })
      ).role
    ).toBe("admin");

    // Assign tasks to member and admin1, then remove member -> member's task is unassigned
    const memberTask = (
      await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${admin1Token}`)
        .send({ title: "Member Task", assignedTo: member._id.toString() })
    ).body.data;
    const adminTask = (
      await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${admin1Token}`)
        .send({ title: "Admin Task", assignedTo: admin1._id.toString() })
    ).body.data;

    const removeMemberRes = await request(app)
      .delete(`/api/v1/projects/${project._id}/members/${member._id}`)
      .set("Authorization", `Bearer ${admin1Token}`);
    expect(removeMemberRes.status).toBe(200);

    expect((await Task.findById(memberTask._id)).assignedTo).toBeUndefined();
    expect((await Task.findById(adminTask._id)).assignedTo.toString()).toBe(
      admin1._id.toString()
    );

    // With a second admin added, demoting admin1 succeeds, leaving admin2 as protected last admin
    await request(app)
      .post(`/api/v1/projects/${project._id}/members`)
      .set("Authorization", `Bearer ${admin1Token}`)
      .send({ email: "admin2@example.com", role: "admin" });

    const demoteFirst = await request(app)
      .put(`/api/v1/projects/${project._id}/members/${admin1._id}`)
      .set("Authorization", `Bearer ${admin2Token}`)
      .send({ newRole: "project_admin" });
    expect(demoteFirst.status).toBe(200);

    const demoteRemaining = await request(app)
      .put(`/api/v1/projects/${project._id}/members/${admin2._id}`)
      .set("Authorization", `Bearer ${admin2Token}`)
      .send({ newRole: "member" });
    expect(demoteRemaining.status).toBe(400);
  });

  it("supports page and limit pagination with metadata for getProjects, getTasks, and getNotes", async () => {
    const user = await User.create({
      email: "pager@example.com",
      username: "pager",
      password: "Password123",
      isEmailVerified: true,
    });
    const token = user.generateAccessToken();

    const projects = [];
    for (let i = 1; i <= 3; i++) {
      const res = await request(app)
        .post("/api/v1/projects/")
        .set("Authorization", `Bearer ${token}`)
        .send({ name: `Paged Project ${i}` });
      expect(res.status).toBe(201);
      projects.push(res.body.data);
    }

    const mainProjectId = projects[0]._id;
    for (let i = 1; i <= 3; i++) {
      const tRes = await request(app)
        .post(`/api/v1/tasks/${mainProjectId}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ title: `Paged Task ${i}` });
      expect(tRes.status).toBe(201);

      const nRes = await request(app)
        .post(`/api/v1/notes/${mainProjectId}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ content: `Paged Note ${i}` });
      expect(nRes.status).toBe(201);
    }

    const pPage1 = await request(app)
      .get("/api/v1/projects/?page=1&limit=2")
      .set("Authorization", `Bearer ${token}`);
    expect(pPage1.status).toBe(200);
    expect(pPage1.body.data).toHaveLength(2);
    expect(pPage1.body.pagination).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const pPage2 = await request(app)
      .get("/api/v1/projects/?page=2&limit=2")
      .set("Authorization", `Bearer ${token}`);
    expect(pPage2.status).toBe(200);
    expect(pPage2.body.data).toHaveLength(1);
    expect(pPage2.body.pagination).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: false,
      hasPrevPage: true,
    });

    const tPage1 = await request(app)
      .get(`/api/v1/tasks/${mainProjectId}?page=1&limit=2`)
      .set("Authorization", `Bearer ${token}`);
    expect(tPage1.status).toBe(200);
    expect(tPage1.body.data).toHaveLength(2);
    expect(tPage1.body.pagination).toMatchObject({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const tPage2 = await request(app)
      .get(`/api/v1/tasks/${mainProjectId}?page=2&limit=2`)
      .set("Authorization", `Bearer ${token}`);
    expect(tPage2.status).toBe(200);
    expect(tPage2.body.data).toHaveLength(1);
    expect(tPage2.body.pagination.hasNextPage).toBe(false);
    expect(tPage2.body.pagination.hasPrevPage).toBe(true);

    const nPage1 = await request(app)
      .get(`/api/v1/notes/${mainProjectId}?page=1&limit=2`)
      .set("Authorization", `Bearer ${token}`);
    expect(nPage1.status).toBe(200);
    expect(nPage1.body.data).toHaveLength(2);
    expect(nPage1.body.pagination).toMatchObject({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const nPage2 = await request(app)
      .get(`/api/v1/notes/${mainProjectId}?page=2&limit=2`)
      .set("Authorization", `Bearer ${token}`);
    expect(nPage2.status).toBe(200);
    expect(nPage2.body.data).toHaveLength(1);
    expect(nPage2.body.pagination.hasNextPage).toBe(false);
    expect(nPage2.body.pagination.hasPrevPage).toBe(true);
  });

  it("revokes previously issued refresh tokens on changeCurrentPassword and resetForgotPassword (401)", async () => {
    const user = await User.create({
      email: "revoke@example.com",
      username: "revokeuser",
      password: "Password123",
      isEmailVerified: true,
    });

    // 1. Login -> verify refreshToken is stored hashed (not plaintext) and changeCurrentPassword clears it
    const login1 = await request(app).post("/api/v1/auth/login").send({
      email: "revoke@example.com",
      password: "Password123",
    });
    expect(login1.status).toBe(200);
    const { accessToken: token1, refreshToken: refresh1 } = login1.body.data;

    const dbBeforeChange = await User.findById(user._id);
    expect(dbBeforeChange.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(dbBeforeChange.refreshToken).not.toBe(refresh1);

    const changeRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${token1}`)
      .send({ oldPassword: "Password123", newPassword: "Password456" });
    expect(changeRes.status).toBe(200);

    const dbAfterChange = await User.findById(user._id);
    expect(dbAfterChange.refreshToken).toBe("");

    const reuseAfterChange = await request(app)
      .post("/api/v1/auth/refresh-token")
      .send({ refreshToken: refresh1 });
    expect(reuseAfterChange.status).toBe(401);

    // 2. Login with new password -> forgot-password -> reset-password clears refreshToken
    const login2 = await request(app).post("/api/v1/auth/login").send({
      email: "revoke@example.com",
      password: "Password456",
    });
    expect(login2.status).toBe(200);
    const { refreshToken: refresh2 } = login2.body.data;

    const forgotRes = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "revoke@example.com" });
    expect(forgotRes.status).toBe(200);
    expect(smtp.messages).toHaveLength(1);

    const resetMatch = smtp.messages[0].decoded.match(
      /reset-password\/([a-f0-9]{40})/
    );
    expect(resetMatch).not.toBeNull();

    const resetRes = await request(app)
      .post(`/api/v1/auth/reset-password/${resetMatch[1]}`)
      .send({ newPassword: "Password789" });
    expect(resetRes.status).toBe(200);

    const dbAfterReset = await User.findById(user._id);
    expect(dbAfterReset.refreshToken).toBe("");

    const reuseAfterReset = await request(app)
      .post("/api/v1/auth/refresh-token")
      .send({ refreshToken: refresh2 });
    expect(reuseAfterReset.status).toBe(401);
  });

  it("syncs and creates query-aligned compound indexes across Task, SubTask, ProjectMember, and ProjectNote", async () => {
    await Promise.all([
      Task.syncIndexes(),
      SubTask.syncIndexes(),
      ProjectMember.syncIndexes(),
      ProjectNote.syncIndexes(),
    ]);

    const [taskIndexes, subTaskIndexes, memberIndexes, noteIndexes] =
      await Promise.all([
        Task.collection.indexes(),
        SubTask.collection.indexes(),
        ProjectMember.collection.indexes(),
        ProjectNote.collection.indexes(),
      ]);

    const hasIndex = (indexes, keySpec) =>
      indexes.some(
        (idx) => JSON.stringify(idx.key) === JSON.stringify(keySpec)
      );

    expect(hasIndex(taskIndexes, { project: 1, createdAt: -1 })).toBe(true);
    expect(hasIndex(taskIndexes, { project: 1, status: 1 })).toBe(true);
    expect(hasIndex(taskIndexes, { assignedTo: 1 })).toBe(true);
    expect(hasIndex(subTaskIndexes, { task: 1, createdAt: 1 })).toBe(true);
    expect(hasIndex(memberIndexes, { user: 1, project: 1 })).toBe(true);
    expect(hasIndex(memberIndexes, { project: 1, createdAt: 1 })).toBe(true);
    expect(hasIndex(noteIndexes, { project: 1, createdAt: -1 })).toBe(true);
  });
});
