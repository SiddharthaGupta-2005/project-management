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
} from "vitest";
import app from "../../src/app.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { Task } from "../../src/models/task.models.js";
import { User } from "../../src/models/user.models.js";
import { IssueComment } from "../../src/models/issue-comment.models.js";
import { IssueActivity } from "../../src/models/issue-activity.models.js";
import { IssueLink } from "../../src/models/issue-link.models.js";
import { ensureJiraBackfill } from "../../src/utils/jira-backfill.js";
import {
  clearMongoCollections,
  snapshotUploadDir,
  startMemoryMongo,
  stopMemoryMongo,
} from "./helpers.js";

async function createVerifiedUser({ email, username }) {
  const user = await User.create({
    email,
    username,
    fullName: username,
    password: "Password123",
    isEmailVerified: true,
  });
  return { user, token: user.generateAccessToken() };
}

describe("Milestone 1 Integration: Jira Core Engine, Workflows, Collaboration & Backfill", () => {
  let mongo;
  let uploads;

  beforeAll(async () => {
    const started = await startMemoryMongo();
    mongo = started.mongo;
    uploads = snapshotUploadDir();
  });

  beforeEach(async () => {
    await clearMongoCollections();
  });

  afterEach(() => {
    uploads.cleanupNewFiles();
  });

  afterAll(async () => {
    uploads.cleanupNewFiles();
    await stopMemoryMongo(mongo);
  });

  it("ensureJiraBackfill idempotently backfills legacy projects and tasks", async () => {
    const { user: owner } = await createVerifiedUser({
      email: "backfill@example.com",
      username: "backfill_owner",
    });

    // Insert legacy-style documents directly via collection to bypass schema defaults
    const proj1Id = new mongoose.Types.ObjectId();
    const proj2Id = new mongoose.Types.ObjectId();
    await Project.collection.insertMany([
      {
        _id: proj1Id,
        name: "Shared Audit Project",
        createdBy: owner._id,
        createdAt: new Date("2025-01-01"),
        updatedAt: new Date("2025-01-01"),
      },
      {
        _id: proj2Id,
        name: "Second Alpha Project",
        createdBy: owner._id,
        createdAt: new Date("2025-01-02"),
        updatedAt: new Date("2025-01-02"),
      },
    ]);

    const t1Id = new mongoose.Types.ObjectId();
    const t2Id = new mongoose.Types.ObjectId();
    await Task.collection.insertMany([
      {
        _id: t1Id,
        title: "Legacy Task 1",
        project: proj1Id,
        assignedBy: owner._id,
        status: "todo",
        createdAt: new Date("2025-01-01"),
        updatedAt: new Date("2025-01-01"),
      },
      {
        _id: t2Id,
        title: "Legacy Task 2",
        project: proj1Id,
        assignedBy: owner._id,
        status: "done",
        createdAt: new Date("2025-01-02"),
        updatedAt: new Date("2025-01-02"),
      },
    ]);

    const first = await ensureJiraBackfill();
    expect(first.updatedProjects).toBe(2);
    expect(first.updatedTasks).toBe(2);

    const p1 = await Project.findById(proj1Id);
    const p2 = await Project.findById(proj2Id);
    expect(p1.key).toBe("SAP");
    expect(p2.key).toBe("SAP2");
    expect(p1.workflowColumns).toHaveLength(4);
    expect(p1.issueSequence).toBe(2);

    const t1 = await Task.findById(t1Id);
    const t2 = await Task.findById(t2Id);
    expect(t1.issueNumber).toBe(1);
    expect(t1.issueKey).toBe("SAP-1");
    expect(t1.reporter.toString()).toBe(owner._id.toString());
    expect(t1.issueType).toBe("task");
    expect(t1.priority).toBe("medium");
    expect(t1.rank).toBe(1000);
    expect(t2.issueNumber).toBe(2);
    expect(t2.issueKey).toBe("SAP-2");

    // Second run is a no-op
    const second = await ensureJiraBackfill();
    expect(second).toEqual({ updatedProjects: 0, updatedTasks: 0 });
  });

  it("auto-generates unique owner-scoped project keys, supports workflow customization with fallbackStatus migration, and updates labels", async () => {
    const { token: ownerToken } = await createVerifiedUser({
      email: "wfowner@example.com",
      username: "wfowner",
    });
    const { token: otherToken } = await createVerifiedUser({
      email: "wfother@example.com",
      username: "wfother",
    });

    const p1 = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Core Platform", projectType: "kanban", labels: ["api"] });
    expect(p1.status).toBe(201);
    expect(p1.body.data.key).toBe("CP");
    expect(p1.body.data.projectType).toBe("kanban");
    expect(p1.body.data.labels).toEqual(["api"]);

    // Same derived base for same owner gets suffix
    const p2 = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Cloud Portal" });
    expect(p2.status).toBe(201);
    expect(p2.body.data.key).toBe("CP2");

    // Different owner can reuse key "CP"
    const pOther = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ name: "Different Name", key: "CP" });
    expect(pOther.status).toBe(201);
    expect(pOther.body.data.key).toBe("CP");

    const projectId = p1.body.data._id;

    // Create task in in_review
    const taskRes = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ title: "Review PR", status: "in_review", labels: ["api", "ui"] });
    expect(taskRes.status).toBe(201);
    expect(taskRes.body.data.issueKey).toBe("CP-1");

    // Removing in_review without fallbackStatus fails (400)
    const badWf = await request(app)
      .put(`/api/v1/projects/${projectId}/workflow`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        workflowColumns: [
          { id: "todo", name: "To Do", category: "todo" },
          { id: "done", name: "Done", category: "done" },
        ],
      });
    expect(badWf.status).toBe(400);

    // Removing in_review WITH fallbackStatus: "done" migrates task and stamps resolvedAt
    const okWf = await request(app)
      .put(`/api/v1/projects/${projectId}/workflow`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        workflowColumns: [
          { id: "todo", name: "To Do", category: "todo", wipLimit: 5 },
          { id: "done", name: "Done", category: "done", wipLimit: null },
        ],
        fallbackStatus: "done",
      });
    expect(okWf.status).toBe(200);
    expect(okWf.body.data.workflowColumns).toHaveLength(2);

    const migratedTask = await Task.findById(taskRes.body.data._id);
    expect(migratedTask.status).toBe("done");
    expect(migratedTask.resolvedAt).toBeTruthy();

    // Labels update with removeFromIssues
    const lblRes = await request(app)
      .put(`/api/v1/projects/${projectId}/labels`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ labels: ["ui"], removeFromIssues: true });
    expect(lblRes.status).toBe(200);
    const updatedTask = await Task.findById(taskRes.body.data._id);
    expect(updatedTask.labels).toEqual(["ui"]);
  });

  it("handles concurrent issue creation, epic links, activity diffs, reordering, attachments delete, watch, comments/@mentions, issue links, summary, and cascade delete", async () => {
    const { user: admin, token: adminToken } = await createVerifiedUser({
      email: "jiraadmin@example.com",
      username: "jiraadmin",
    });
    const { user: member, token: memberToken } = await createVerifiedUser({
      email: "jiramember@example.com",
      username: "jiramember",
    });

    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Jira Core", key: "JC" });
    const projectId = projRes.body.data._id;

    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: "jiramember@example.com", role: "member" })
      .expect(201);

    // Create Epic first
    const epicRes = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ title: "Auth Epic", issueType: "epic", priority: "highest" });
    expect(epicRes.status).toBe(201);
    expect(epicRes.body.data.issueKey).toBe("JC-1");
    const epicId = epicRes.body.data._id;

    // Concurrent issue creation produces gap-free unique keys
    const concurrent = await Promise.all([
      request(app)
        .post(`/api/v1/tasks/${projectId}`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({ title: "Story A", issueType: "story", epic: epicId, storyPoints: 5 }),
      request(app)
        .post(`/api/v1/tasks/${projectId}`)
        .set("Authorization", `Bearer ${memberToken}`)
        .send({ title: "Bug B", issueType: "bug", priority: "high" }),
      request(app)
        .post(`/api/v1/tasks/${projectId}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ title: "Task C", issueType: "task" }),
    ]);
    expect(concurrent.every((r) => r.status === 201)).toBe(true);
    const keys = concurrent.map((r) => r.body.data.issueKey).sort();
    expect(keys).toEqual(["JC-2", "JC-3", "JC-4"]);

    const storyAId = concurrent[0].body.data._id;
    const bugBId = concurrent[1].body.data._id;
    const taskCId = concurrent[2].body.data._id;

    // Reject self-epic or non-epic parent
    const badEpic = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${storyAId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ epic: bugBId });
    expect(badEpic.status).toBe(400);

    // Update status to done -> stamps resolvedAt and records IssueActivity
    const doneRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${storyAId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ status: "done", priority: "highest" });
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.data.resolvedAt).toBeTruthy();

    // Reopen -> clears resolvedAt
    const reopenRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${storyAId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ status: "in_progress" });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.resolvedAt).toBeNull();

    // Reorder taskC between storyA and bugB
    const reorderRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${taskCId}/reorder`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({
        status: "in_progress",
        beforeTaskId: storyAId,
        afterTaskId: bugBId,
      });
    expect(reorderRes.status).toBe(200);
    expect(reorderRes.body.data.status).toBe("in_progress");

    // Watch / Unwatch
    const watchRes = await request(app)
      .post(`/api/v1/tasks/${projectId}/t/${bugBId}/watch`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(watchRes.status).toBe(200);
    expect(
      watchRes.body.data.watchers.some((w) => w._id === admin._id.toString())
    ).toBe(true);

    const unwatchRes = await request(app)
      .delete(`/api/v1/tasks/${projectId}/t/${bugBId}/watch`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(unwatchRes.status).toBe(200);

    // Comments CRUD with @mention
    const commentRes = await request(app)
      .post(`/api/v1/tasks/${projectId}/t/${storyAId}/comments`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ body: "Hey @jiraadmin please review this!" });
    expect(commentRes.status).toBe(201);
    expect(commentRes.body.data.mentions).toHaveLength(1);
    expect(commentRes.body.data.mentions[0].username).toBe("jiraadmin");
    const commentId = commentRes.body.data._id;

    // Non-author cannot edit comment (403)
    const editForbidden = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${storyAId}/comments/${commentId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ body: "Hijacked" });
    expect(editForbidden.status).toBe(403);

    // Author can edit
    const editOk = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${storyAId}/comments/${commentId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ body: "Updated comment @jiraadmin" });
    expect(editOk.status).toBe(200);
    expect(editOk.body.data.editedAt).toBeTruthy();

    // Issue Links (symmetric resolution)
    const linkRes = await request(app)
      .post(`/api/v1/tasks/${projectId}/t/${bugBId}/links`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ targetTaskId: storyAId, linkType: "blocks" });
    expect(linkRes.status).toBe(201);
    const linkId = linkRes.body.data._id;

    const detailStoryA = await request(app)
      .get(`/api/v1/tasks/${projectId}/t/${storyAId}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(detailStoryA.status).toBe(200);
    expect(detailStoryA.body.data.commentCount).toBe(1);
    expect(detailStoryA.body.data.links).toHaveLength(1);
    expect(detailStoryA.body.data.links[0].linkType).toBe("is_blocked_by");
    expect(detailStoryA.body.data.links[0].issue._id).toBe(bugBId);

    // Attachment upload + delete
    const attUpload = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${storyAId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .attach("attachments", Buffer.from("hello-att"), {
        filename: "note.txt",
        contentType: "text/plain",
      });
    expect(attUpload.status).toBe(200);
    const attFilename = decodeURIComponent(
      attUpload.body.data.attachments[0].url.split("/attachments/").pop()
    );

    const attDel = await request(app)
      .delete(`/api/v1/tasks/${projectId}/t/${storyAId}/attachments/${attFilename}`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(attDel.status).toBe(200);
    expect(attDel.body.data.attachments).toHaveLength(0);

    // Summary & Activity endpoints
    const summaryRes = await request(app)
      .get(`/api/v1/projects/${projectId}/summary`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.totalIssues).toBe(4);
    expect(summaryRes.body.data.byType.epic).toBe(1);

    const projActRes = await request(app)
      .get(`/api/v1/projects/${projectId}/activity`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(projActRes.status).toBe(200);
    expect(projActRes.body.data.length).toBeGreaterThan(0);

    const taskActRes = await request(app)
      .get(`/api/v1/tasks/${projectId}/t/${storyAId}/activity`)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(taskActRes.status).toBe(200);
    expect(taskActRes.body.data.length).toBeGreaterThan(0);

    // Delete link
    await request(app)
      .delete(`/api/v1/tasks/${projectId}/t/${bugBId}/links/${linkId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .expect(200);

    // Delete project cascades to IssueComment, IssueActivity, IssueLink
    await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(await IssueComment.countDocuments({ project: projectId })).toBe(0);
    expect(await IssueActivity.countDocuments({ project: projectId })).toBe(0);
    expect(await IssueLink.countDocuments({ project: projectId })).toBe(0);
  });

  it("supports multipart FormData with JSON-stringified labels and empty-string clearing of optional numeric/date fields", async () => {
    const { token: ownerToken } = await createVerifiedUser({
      email: "formdata@example.com",
      username: "formdata_user",
    });

    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "FormData Project", key: "FD" })
      .expect(201);
    const projectId = projRes.body.data._id;

    // Create via multipart FormData with JSON-stringified labels and numeric/date fields
    const createRes = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .field("title", "Multipart Issue")
      .field("labels", JSON.stringify(["ui", "urgent"]))
      .field("storyPoints", "8")
      .field("originalEstimateMinutes", "120")
      .field("remainingEstimateMinutes", "90")
      .field("startDate", "2026-01-10")
      .field("dueDate", "2026-01-20");

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.labels).toEqual(["ui", "urgent"]);
    expect(createRes.body.data.storyPoints).toBe(8);
    expect(createRes.body.data.originalEstimateMinutes).toBe(120);
    expect(createRes.body.data.remainingEstimateMinutes).toBe(90);
    expect(createRes.body.data.startDate).toBeTruthy();
    expect(createRes.body.data.dueDate).toBeTruthy();

    const taskId = createRes.body.data._id;

    // Clear fields via multipart FormData with '[]' and ""
    const clearRes = await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${taskId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .field("title", "Multipart Issue Updated")
      .field("labels", "[]")
      .field("storyPoints", "")
      .field("originalEstimateMinutes", "")
      .field("remainingEstimateMinutes", "")
      .field("startDate", "")
      .field("dueDate", "");

    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.labels).toEqual([]);
    expect(clearRes.body.data.storyPoints).toBeNull();
    expect(clearRes.body.data.originalEstimateMinutes).toBeNull();
    expect(clearRes.body.data.remainingEstimateMinutes).toBeNull();
    expect(clearRes.body.data.startDate).toBeNull();
    expect(clearRes.body.data.dueDate).toBeNull();
  });
});
