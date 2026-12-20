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
import { Component } from "../../src/models/component.models.js";
import { SavedFilter } from "../../src/models/saved-filter.models.js";
import { Sprint } from "../../src/models/sprint.models.js";
import { Task } from "../../src/models/task.models.js";
import { User } from "../../src/models/user.models.js";
import { Version } from "../../src/models/version.models.js";
import { Worklog } from "../../src/models/worklog.models.js";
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

describe("Milestone 2 Integration: Sprints, Worklogs, Bulk, Components, Releases, Search & Filters", () => {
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

  it("enforces single active sprint, snapshots committed/completed points, moves incomplete issues, and supports sprint metrics", async () => {
    const { token: adminToken } = await createVerifiedUser({
      email: "sprintadmin@example.com",
      username: "sprintadmin",
    });
    const { token: memberToken } = await createVerifiedUser({
      email: "sprintmember@example.com",
      username: "sprintmember",
    });

    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Agile Scrum", key: "AS" })
      .expect(201);
    const projectId = projRes.body.data._id;

    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: "sprintmember@example.com", role: "member" })
      .expect(201);

    // Member cannot create sprint (403)
    await request(app)
      .post(`/api/v1/sprints/${projectId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ name: "Sprint 1" })
      .expect(403);

    const s1 = await request(app)
      .post(`/api/v1/sprints/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Sprint 1", goal: "Ship M2" })
      .expect(201);
    const s2 = await request(app)
      .post(`/api/v1/sprints/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Sprint 2" })
      .expect(201);

    const s1Id = s1.body.data._id;
    const s2Id = s2.body.data._id;

    // Create 2 tasks in Sprint 1 (5 + 3 points)
    const t1 = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ title: "Done Story", storyPoints: 5, sprint: s1Id, status: "done" })
      .expect(201);
    const t2 = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ title: "Open Bug", issueType: "bug", storyPoints: 3, sprint: s1Id })
      .expect(201);

    // Start Sprint 1 -> committedPoints = 8
    const start1 = await request(app)
      .post(`/api/v1/sprints/${projectId}/${s1Id}/start`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({})
      .expect(200);
    expect(start1.body.data.status).toBe("active");
    expect(start1.body.data.committedPoints).toBe(8);

    // Starting Sprint 2 while Sprint 1 is active returns 409
    await request(app)
      .post(`/api/v1/sprints/${projectId}/${s2Id}/start`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({})
      .expect(409);

    // Metrics
    const metricsRes = await request(app)
      .get(`/api/v1/sprints/${projectId}/${s1Id}/metrics`)
      .set("Authorization", `Bearer ${memberToken}`)
      .expect(200);
    expect(metricsRes.body.data.totalPoints).toBe(8);
    expect(metricsRes.body.data.completedPoints).toBe(5);
    expect(metricsRes.body.data.remainingPoints).toBe(3);

    // Complete Sprint 1 moving incomplete issues to Sprint 2
    const compRes = await request(app)
      .post(`/api/v1/sprints/${projectId}/${s1Id}/complete`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ moveIncompleteToSprintId: s2Id })
      .expect(200);
    expect(compRes.body.data.sprint.completedPoints).toBe(5);
    expect(compRes.body.data.movedIncompleteCount).toBe(1);

    const movedTask = await Task.findById(t2.body.data._id);
    expect(movedTask.sprint.toString()).toBe(s2Id);

    // Delete Sprint 2 moves task back to backlog (sprint: null)
    await request(app)
      .delete(`/api/v1/sprints/${projectId}/${s2Id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const backlogTask = await Task.findById(t2.body.data._id);
    expect(backlogTask.sprint).toBeNull();
    expect(await Task.findById(t1.body.data._id)).toBeTruthy();
  });

  it("manages worklogs rollups, bulk updates/deletes, components, versions & release roll, and cascade deletions", async () => {
    const { user: admin, token: adminToken } = await createVerifiedUser({
      email: "m2admin@example.com",
      username: "m2admin",
    });
    const { token: memberToken } = await createVerifiedUser({
      email: "m2member@example.com",
      username: "m2member",
    });

    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Platform", key: "PLT" })
      .expect(201);
    const projectId = projRes.body.data._id;

    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: "m2member@example.com", role: "member" })
      .expect(201);

    // Components & Versions
    const compRes = await request(app)
      .post(`/api/v1/projects/${projectId}/components`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Auth", lead: admin._id.toString(), defaultAssigneeType: "component_lead" })
      .expect(201);
    const compId = compRes.body.data._id;

    const v1Res = await request(app)
      .post(`/api/v1/projects/${projectId}/versions`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "v1.0.0" })
      .expect(201);
    const v2Res = await request(app)
      .post(`/api/v1/projects/${projectId}/versions`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "v1.1.0" })
      .expect(201);
    const v1Id = v1Res.body.data._id;
    const v2Id = v2Res.body.data._id;

    const t1 = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({
        title: "Implement OAuth",
        remainingEstimateMinutes: 180,
        components: [compId],
        fixVersions: [v1Id],
      })
      .expect(201);
    const t2 = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({
        title: "Fix Token",
        status: "done",
        fixVersions: [v1Id],
      })
      .expect(201);
    const t1Id = t1.body.data._id;
    const t2Id = t2.body.data._id;

    // Worklogs rollup
    const wlRes = await request(app)
      .post(`/api/v1/tasks/${projectId}/t/${t1Id}/worklogs`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ timeSpentMinutes: 60, description: "Paired on OAuth" })
      .expect(201);
    const wlId = wlRes.body.data._id;

    let taskDoc = await Task.findById(t1Id);
    expect(taskDoc.timeSpentMinutes).toBe(60);
    expect(taskDoc.remainingEstimateMinutes).toBe(120);

    await request(app)
      .delete(`/api/v1/tasks/${projectId}/t/${t1Id}/worklogs/${wlId}`)
      .set("Authorization", `Bearer ${memberToken}`)
      .expect(200);

    taskDoc = await Task.findById(t1Id);
    expect(taskDoc.timeSpentMinutes).toBe(0);

    // Release v1.0.0 -> rolls unfinished t1 to v1.1.0, keeps done t2 on v1.0.0
    const relRes = await request(app)
      .post(`/api/v1/projects/${projectId}/versions/${v1Id}/release`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ moveToVersionId: v2Id })
      .expect(200);
    expect(relRes.body.data.movedIncompleteCount).toBe(1);

    const t1AfterRel = await Task.findById(t1Id);
    expect(t1AfterRel.fixVersions.map(String)).toEqual([v2Id]);

    // Delete component pulls from tasks
    await request(app)
      .delete(`/api/v1/projects/${projectId}/components/${compId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    const t1AfterComp = await Task.findById(t1Id);
    expect(t1AfterComp.components).toHaveLength(0);

    // Bulk update by member succeeds, bulk delete by member returns 403
    await request(app)
      .post(`/api/v1/tasks/${projectId}/bulk`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ taskIds: [t1Id, t2Id], action: "update", updates: { addLabel: "m2" } })
      .expect(200);

    await request(app)
      .post(`/api/v1/tasks/${projectId}/bulk`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ taskIds: [t1Id], action: "delete" })
      .expect(403);

    // Delete project cascades
    await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(await Sprint.countDocuments({ project: projectId })).toBe(0);
    expect(await Worklog.countDocuments({ project: projectId })).toBe(0);
    expect(await Component.countDocuments({ project: projectId })).toBe(0);
    expect(await Version.countDocuments({ project: projectId })).toBe(0);
    expect(await SavedFilter.countDocuments({ project: projectId })).toBe(0);
  });

  it("enforces tenant isolation on cross-project search, compiles JQL safely, and manages saved filters", async () => {
    const { token: userAToken } = await createVerifiedUser({
      email: "searcha@example.com",
      username: "searcha",
    });
    const { token: userBToken } = await createVerifiedUser({
      email: "searchb@example.com",
      username: "searchb",
    });

    const pA = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ name: "Alpha", key: "ALP" })
      .expect(201);
    const pB = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${userBToken}`)
      .send({ name: "Beta", key: "BET" })
      .expect(201);

    await request(app)
      .post(`/api/v1/tasks/${pA.body.data._id}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ title: "Alpha Bug", issueType: "bug", priority: "highest" })
      .expect(201);
    await request(app)
      .post(`/api/v1/tasks/${pB.body.data._id}`)
      .set("Authorization", `Bearer ${userBToken}`)
      .send({ title: "Beta Secret Bug", issueType: "bug", priority: "highest" })
      .expect(201);

    // User A JQL search only returns Alpha Bug
    const searchRes = await request(app)
      .get("/api/v1/issues/search")
      .query({ jql: "type = Bug AND priority = Highest AND assignee = currentUser()" })
      .set("Authorization", `Bearer ${userAToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(0); // assignee wasn't set

    const searchRes2 = await request(app)
      .get("/api/v1/issues/search")
      .query({ jql: "type = Bug AND priority = Highest" })
      .set("Authorization", `Bearer ${userAToken}`);
    expect(searchRes2.status).toBe(200);
    expect(searchRes2.body.data).toHaveLength(1);
    expect(searchRes2.body.data[0].title).toBe("Alpha Bug");

    // Invalid JQL returns 400
    await request(app)
      .get("/api/v1/issues/search")
      .query({ jql: "$where = 1" })
      .set("Authorization", `Bearer ${userAToken}`)
      .expect(400);

    // Saved filter CRUD & star
    const filterRes = await request(app)
      .post("/api/v1/filters")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({
        name: "Critical Bugs",
        project: pA.body.data._id,
        jql: "type = Bug AND priority = Highest",
        isSharedWithProject: true,
      })
      .expect(201);
    const filterId = filterRes.body.data._id;

    // User B cannot edit or delete User A's filter (403)
    await request(app)
      .put(`/api/v1/filters/${filterId}`)
      .set("Authorization", `Bearer ${userBToken}`)
      .send({ name: "Hijack" })
      .expect(403);
    await request(app)
      .delete(`/api/v1/filters/${filterId}`)
      .set("Authorization", `Bearer ${userBToken}`)
      .expect(403);

    await request(app)
      .put(`/api/v1/filters/${filterId}`)
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ toggleStar: true })
      .expect(200);

    const listFilters = await request(app)
      .get("/api/v1/filters")
      .set("Authorization", `Bearer ${userAToken}`)
      .expect(200);
    expect(listFilters.body.data).toHaveLength(1);
    expect(listFilters.body.data[0].starredBy).toHaveLength(1);
  });
});
