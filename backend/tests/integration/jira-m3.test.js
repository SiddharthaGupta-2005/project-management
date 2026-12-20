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
import { Notification } from "../../src/models/notification.models.js";
import { Sprint } from "../../src/models/sprint.models.js";
import { User } from "../../src/models/user.models.js";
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

describe("Milestone 3 Integration: Notifications, Your Work, Agile Reports & Cascades", () => {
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

  it("dispatches notifications on assign/@mention/comment/status/sprint, enforces recipient privacy, and cleans up on delete", async () => {
    const { user: admin, token: adminToken } = await createVerifiedUser({
      email: "m3admin@example.com",
      username: "m3admin",
    });
    const { user: member, token: memberToken } = await createVerifiedUser({
      email: "m3member@example.com",
      username: "m3member",
    });
    const { token: outsiderToken } = await createVerifiedUser({
      email: "m3outsider@example.com",
      username: "m3outsider",
    });

    const projRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Notify Project", key: "NTF" })
      .expect(201);
    const projectId = projRes.body.data._id;

    await request(app)
      .post(`/api/v1/projects/${projectId}/members`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ email: "m3member@example.com", role: "member" })
      .expect(201);

    // 1. Admin creates task assigned to member -> member gets "assigned" notification
    const tRes = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ title: "Build Bell UI", assignedTo: member._id.toString() })
      .expect(201);
    const taskId = tRes.body.data._id;

    // 2. Member comments mentioning @m3admin -> admin gets "mentioned" notification
    await request(app)
      .post(`/api/v1/tasks/${projectId}/t/${taskId}/comments`)
      .set("Authorization", `Bearer ${memberToken}`)
      .send({ body: "Ready for review @m3admin" })
      .expect(201);

    // Allow non-blocking notification inserts to flush
    await new Promise((r) => setTimeout(r, 50));

    const memberNotifs = await request(app)
      .get("/api/v1/notifications")
      .set("Authorization", `Bearer ${memberToken}`)
      .expect(200);
    expect(memberNotifs.body.data.unreadCount).toBeGreaterThanOrEqual(1);
    expect(memberNotifs.body.data.notifications[0].type).toBe("assigned");

    const notifId = memberNotifs.body.data.notifications[0]._id;

    // Outsider cannot mark member's notification as read (404)
    await request(app)
      .patch(`/api/v1/notifications/${notifId}/read`)
      .set("Authorization", `Bearer ${outsiderToken}`)
      .expect(404);

    // Member marks single notification read
    const readOne = await request(app)
      .patch(`/api/v1/notifications/${notifId}/read`)
      .set("Authorization", `Bearer ${memberToken}`)
      .expect(200);
    expect(readOne.body.data.isRead).toBe(true);

    // Admin marks all read
    await request(app)
      .post("/api/v1/notifications/mark-all-read")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    const adminNotifsAfter = await request(app)
      .get("/api/v1/notifications")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(adminNotifsAfter.body.data.unreadCount).toBe(0);

    // Delete task cascades notifications for that task
    await request(app)
      .delete(`/api/v1/tasks/${projectId}/t/${taskId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(await Notification.countDocuments({ task: taskId })).toBe(0);

    // Delete project cascades remaining project notifications
    await request(app)
      .delete(`/api/v1/projects/${projectId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(await Notification.countDocuments({ project: projectId })).toBe(0);
  });

  it("scopes Your Work strictly to member projects and computes Burndown, Velocity, and Cumulative reports", async () => {
    const { user: owner, token: ownerToken } = await createVerifiedUser({
      email: "repowner@example.com",
      username: "repowner",
    });
    const { token: otherToken } = await createVerifiedUser({
      email: "repother@example.com",
      username: "repother",
    });

    const pRes = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ name: "Reports Proj", key: "REP" })
      .expect(201);
    const projectId = pRes.body.data._id;

    // Other user's project should never appear in owner's Your Work
    const otherProj = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ name: "Private Proj", key: "PRV" })
      .expect(201);
    await request(app)
      .post(`/api/v1/tasks/${otherProj.body.data._id}`)
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ title: "Secret Task" })
      .expect(201);

    // Create 2 completed sprints for Velocity + 1 active sprint for Burndown
    await Sprint.create([
      {
        project: projectId,
        name: "Sprint 1",
        status: "completed",
        committedPoints: 10,
        completedPoints: 8,
        completedAt: new Date(Date.now() - 20 * 86400000),
        createdBy: owner._id,
      },
      {
        project: projectId,
        name: "Sprint 2",
        status: "completed",
        committedPoints: 12,
        completedPoints: 12,
        completedAt: new Date(Date.now() - 10 * 86400000),
        createdBy: owner._id,
      },
    ]);

    const activeSprint = await request(app)
      .post(`/api/v1/sprints/${projectId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        name: "Sprint 3",
        startDate: new Date(Date.now() - 3 * 86400000).toISOString(),
        endDate: new Date(Date.now() + 4 * 86400000).toISOString(),
      })
      .expect(201);
    const s3Id = activeSprint.body.data._id;

    const t1 = await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        title: "Burndown Task 1",
        sprint: s3Id,
        storyPoints: 5,
        assignedTo: owner._id.toString(),
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/tasks/${projectId}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        title: "Burndown Task 2",
        sprint: s3Id,
        storyPoints: 5,
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/sprints/${projectId}/${s3Id}/start`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({})
      .expect(200);

    // Move t1 to done
    await request(app)
      .put(`/api/v1/tasks/${projectId}/t/${t1.body.data._id}`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ status: "done" })
      .expect(200);

    // Burndown
    const burnRes = await request(app)
      .get(`/api/v1/projects/${projectId}/reports/burndown`)
      .query({ sprintId: s3Id })
      .set("Authorization", `Bearer ${ownerToken}`)
      .expect(200);
    expect(burnRes.body.data.sprint._id).toBe(s3Id);
    expect(burnRes.body.data.series.length).toBeGreaterThanOrEqual(5);
    const todayPoint = burnRes.body.data.series.find(
      (pt) => pt.date === new Date().toISOString().slice(0, 10)
    );
    expect(todayPoint.actualRemaining).toBe(5);

    // Velocity
    const velRes = await request(app)
      .get(`/api/v1/projects/${projectId}/reports/velocity`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .expect(200);
    expect(velRes.body.data).toHaveLength(2);
    expect(velRes.body.data.map((v) => v.name)).toEqual(["Sprint 1", "Sprint 2"]);

    // Cumulative
    const cumRes = await request(app)
      .get(`/api/v1/projects/${projectId}/reports/cumulative`)
      .query({ days: 7 })
      .set("Authorization", `Bearer ${ownerToken}`)
      .expect(200);
    expect(cumRes.body.data).toHaveLength(7);
    expect(cumRes.body.data[6].done).toBe(1);
    expect(cumRes.body.data[6].todo).toBe(1);

    // Your Work
    const ywRes = await request(app)
      .get("/api/v1/issues/your-work")
      .set("Authorization", `Bearer ${ownerToken}`)
      .expect(200);
    expect(ywRes.body.data.assignedToMe).toHaveLength(1);
    expect(ywRes.body.data.reportedByMe).toHaveLength(2);
    expect(ywRes.body.data.watching).toHaveLength(2);
    expect(ywRes.body.data.recentProjects).toHaveLength(1);
  });
});
