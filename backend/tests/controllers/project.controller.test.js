import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/models/user.models.js", () => ({
  User: { findOne: vi.fn() },
}));
vi.mock("../../src/models/project.models.js", () => ({
  Project: {
    find: vi.fn(),
    findById: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
    findByIdAndUpdate: vi.fn(),
    findByIdAndDelete: vi.fn(),
  },
  deriveProjectKeyBase: vi.fn(() => "PRJ"),
}));
vi.mock("../../src/models/projectmember.models.js", () => ({
  ProjectMember: {
    aggregate: vi.fn(),
    countDocuments: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findOneAndDelete: vi.fn(),
    deleteMany: vi.fn(),
  },
}));
vi.mock("../../src/models/task.models.js", () => ({
  Task: { find: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("../../src/models/subtask.models.js", () => ({
  SubTask: { deleteMany: vi.fn() },
}));
vi.mock("../../src/models/note.models.js", () => ({
  ProjectNote: { deleteMany: vi.fn() },
}));
vi.mock("../../src/models/issue-comment.models.js", () => ({
  IssueComment: { deleteMany: vi.fn() },
}));
vi.mock("../../src/models/issue-activity.models.js", () => ({
  IssueActivity: { deleteMany: vi.fn(), countDocuments: vi.fn(), find: vi.fn() },
}));
vi.mock("../../src/models/issue-link.models.js", () => ({
  IssueLink: { deleteMany: vi.fn() },
}));
vi.mock("../../src/models/sprint.models.js", () => ({
  Sprint: { deleteMany: vi.fn().mockResolvedValue({}) },
}));
vi.mock("../../src/models/worklog.models.js", () => ({
  Worklog: { deleteMany: vi.fn().mockResolvedValue({}) },
}));
vi.mock("../../src/models/component.models.js", () => ({
  Component: { deleteMany: vi.fn().mockResolvedValue({}) },
}));
vi.mock("../../src/models/version.models.js", () => ({
  Version: { deleteMany: vi.fn().mockResolvedValue({}) },
}));
vi.mock("../../src/models/saved-filter.models.js", () => ({
  SavedFilter: { deleteMany: vi.fn().mockResolvedValue({}) },
}));
vi.mock("../../src/models/notification.models.js", () => ({
  Notification: { deleteMany: vi.fn().mockResolvedValue({}) },
  NotificationTypeEnum: {},
}));
vi.mock("../../src/utils/jira-backfill.js", () => ({
  generateUniqueProjectKey: vi.fn().mockResolvedValue("ALPH"),
}));
vi.mock("../../src/utils/storage.js", () => ({
  deleteFilesFromDisk: vi.fn().mockResolvedValue(undefined),
}));

import { User } from "../../src/models/user.models.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { Task } from "../../src/models/task.models.js";
import { SubTask } from "../../src/models/subtask.models.js";
import { ProjectNote } from "../../src/models/note.models.js";
import { IssueComment } from "../../src/models/issue-comment.models.js";
import { IssueActivity } from "../../src/models/issue-activity.models.js";
import { IssueLink } from "../../src/models/issue-link.models.js";
import { deleteFilesFromDisk } from "../../src/utils/storage.js";
import {
  addMemberToProject,
  createProject,
  deleteMember,
  deleteProject,
  getProjectById,
  getProjectMembers,
  getProjects,
  updateMemberRole,
  updateProject,
} from "../../src/controllers/project.controllers.js";

const oid = () => new mongoose.Types.ObjectId().toString();
const flushAsync = () => new Promise((r) => setTimeout(r, 0));

function createMockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("project controllers", () => {
  it("getProjects aggregates paginated projects for authenticated user using $facet", async () => {
    const userId = oid();
    const list = [{ project: { _id: oid(), name: "Alpha", members: 2 }, role: "admin" }];
    ProjectMember.aggregate.mockResolvedValueOnce([
      { projects: list, meta: [{ total: 7 }] },
    ]);
    const res = createMockRes();

    getProjects({ user: { _id: userId }, query: { page: "2", limit: "3" } }, res, vi.fn());
    await flushAsync();

    expect(ProjectMember.aggregate).toHaveBeenCalledTimes(1);
    const pipeline = ProjectMember.aggregate.mock.calls[0][0];
    expect(pipeline).toEqual(
      expect.arrayContaining([
        { $sort: { "project.createdAt": -1, "project._id": -1 } },
        {
          $facet: {
            projects: [{ $skip: 3 }, { $limit: 3 }],
            meta: [{ $count: "total" }],
          },
        },
      ])
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(list);
    expect(res.json.mock.calls[0][0].pagination).toEqual({
      page: 2,
      limit: 3,
      total: 7,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });
  });

  it("createProject rolls back the created project if ProjectMember.create fails", async () => {
    const userId = oid();
    const projectId = oid();
    Project.findOne.mockResolvedValueOnce(null);
    Project.create.mockResolvedValueOnce({ _id: projectId, name: "OrphanTest" });
    ProjectMember.create.mockRejectedValueOnce(new Error("membership write failed"));
    Project.findByIdAndDelete.mockResolvedValueOnce({ _id: projectId });
    const next = vi.fn();

    createProject(
      { user: { _id: userId }, body: { name: "OrphanTest", description: "" } },
      createMockRes(),
      next
    );
    await flushAsync();

    expect(Project.findByIdAndDelete).toHaveBeenCalledWith(projectId);
    expect(next.mock.calls[0][0].message).toBe("membership write failed");
  });

  it("getProjectById returns 200 for existing project and 404 when missing", async () => {
    const projectId = oid();
    const proj = { _id: projectId, name: "Alpha" };
    Project.findById.mockReturnValueOnce({
      populate: vi.fn(() => ({
        lean: vi.fn().mockResolvedValueOnce(proj),
      })),
    });
    const res = createMockRes();

    getProjectById({ params: { projectId } }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(proj);

    Project.findById.mockReturnValueOnce({
      populate: vi.fn(() => ({
        lean: vi.fn().mockResolvedValueOnce(null),
      })),
    });
    const next = vi.fn();
    getProjectById({ params: { projectId } }, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);
  });

  it("createProject rejects non-string name (400), scopes duplicate check to createdBy (409), handles 11000 race, and allows same name across different users (201)", async () => {
    const userId = oid();
    const otherUserId = oid();
    const nextNonString = vi.fn();
    createProject(
      { body: { name: { $ne: "" } }, user: { _id: userId } },
      createMockRes(),
      nextNonString
    );
    await flushAsync();
    expect(nextNonString.mock.calls[0][0].statusCode).toBe(400);

    Project.findOne.mockResolvedValueOnce({ _id: oid(), name: "Alpha" });
    const nextDup = vi.fn();
    createProject(
      { body: { name: "  Alpha  " }, user: { _id: userId } },
      createMockRes(),
      nextDup
    );
    await flushAsync();
    expect(Project.findOne).toHaveBeenCalledWith({
      name: "Alpha",
      createdBy: new mongoose.Types.ObjectId(userId),
    });
    expect(nextDup.mock.calls[0][0].statusCode).toBe(409);

    const createdProj = { _id: new mongoose.Types.ObjectId(), name: "Alpha" };
    Project.findOne.mockResolvedValueOnce(null);
    Project.create.mockResolvedValueOnce(createdProj);
    ProjectMember.create.mockResolvedValueOnce({});
    const res = createMockRes();

    createProject(
      { body: { name: "Alpha", description: "Desc" }, user: { _id: otherUserId } },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(Project.findOne).toHaveBeenLastCalledWith({
      name: "Alpha",
      createdBy: new mongoose.Types.ObjectId(otherUserId),
    });
    expect(ProjectMember.create).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "admin",
      })
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].data).toEqual(createdProj);

    Project.findOne.mockResolvedValueOnce(null);
    Project.create.mockRejectedValueOnce({ code: 11000 });
    const nextRace = vi.fn();
    createProject(
      { body: { name: "Alpha" }, user: { _id: userId } },
      createMockRes(),
      nextRace
    );
    await flushAsync();
    expect(nextRace.mock.calls[0][0].statusCode).toBe(409);
  });

  it("updateProject validates non-string name (400), checks 404, owner-scoped duplicate name (409), and updates provided fields (200)", async () => {
    const projectId = oid();
    const ownerId = new mongoose.Types.ObjectId();

    const nextNonString = vi.fn();
    updateProject(
      { params: { projectId }, body: { name: 123 } },
      createMockRes(),
      nextNonString
    );
    await flushAsync();
    expect(nextNonString.mock.calls[0][0].statusCode).toBe(400);

    Project.findById.mockResolvedValueOnce(null);
    const next404 = vi.fn();
    updateProject({ params: { projectId }, body: {} }, createMockRes(), next404);
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    Project.findById.mockResolvedValueOnce({ _id: projectId, createdBy: ownerId });
    Project.findOne.mockResolvedValueOnce({ _id: oid(), name: "Dup" });
    const next409 = vi.fn();
    updateProject(
      { params: { projectId }, body: { name: "  Dup  " } },
      createMockRes(),
      next409
    );
    await flushAsync();
    expect(Project.findOne).toHaveBeenCalledWith({
      name: "Dup",
      createdBy: ownerId,
      _id: { $ne: projectId },
    });
    expect(next409.mock.calls[0][0].statusCode).toBe(409);

    const updated = { _id: projectId, name: "New Name" };
    Project.findById.mockResolvedValueOnce({ _id: projectId, createdBy: ownerId });
    Project.findOne.mockResolvedValueOnce(null);
    Project.findByIdAndUpdate.mockResolvedValueOnce(updated);
    const res = createMockRes();

    updateProject(
      { params: { projectId }, body: { name: "New Name" } },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(Project.findByIdAndUpdate).toHaveBeenCalledWith(
      projectId,
      { name: "New Name" },
      { new: true, runValidators: true }
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("deleteProject throws 404 when missing and cascades deletion to members, tasks, subtasks, notes, and attachments", async () => {
    const projectId = oid();
    Project.findByIdAndDelete.mockResolvedValueOnce(null);
    const next = vi.fn();
    deleteProject({ params: { projectId } }, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);

    const taskId = new mongoose.Types.ObjectId();
    const deletedProj = { _id: projectId, name: "Alpha" };
    Project.findByIdAndDelete.mockResolvedValueOnce(deletedProj);
    Task.find.mockReturnValueOnce({
      select: vi.fn().mockResolvedValueOnce([
        {
          _id: taskId,
          attachments: [
            { url: `/api/v1/tasks/${projectId}/attachments/123-spec.pdf` },
          ],
        },
      ]),
    });
    ProjectMember.deleteMany.mockResolvedValueOnce({});
    SubTask.deleteMany.mockResolvedValueOnce({});
    Task.deleteMany.mockResolvedValueOnce({});
    ProjectNote.deleteMany.mockResolvedValueOnce({});
    IssueComment.deleteMany.mockResolvedValueOnce({});
    IssueActivity.deleteMany.mockResolvedValueOnce({});
    IssueLink.deleteMany.mockResolvedValueOnce({});

    const res = createMockRes();
    deleteProject({ params: { projectId } }, res, vi.fn());
    await flushAsync();

    expect(ProjectMember.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(SubTask.deleteMany).toHaveBeenCalledWith({
      task: { $in: [taskId] },
    });
    expect(Task.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(ProjectNote.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(IssueComment.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(IssueActivity.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(IssueLink.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(deleteFilesFromDisk).toHaveBeenCalledWith([
      `/api/v1/tasks/${projectId}/attachments/123-spec.pdf`,
    ]);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("addMemberToProject validates email (400), returns 404 for unknown user, rejects duplicates (409), handles 11000 race, and creates when valid", async () => {
    const projectId = oid();
    const nextBadEmail = vi.fn();
    addMemberToProject(
      { params: { projectId }, body: { email: { $ne: "" }, role: "member" } },
      createMockRes(),
      nextBadEmail
    );
    await flushAsync();
    expect(nextBadEmail.mock.calls[0][0].statusCode).toBe(400);

    User.findOne.mockResolvedValueOnce(null);
    const next = vi.fn();
    addMemberToProject(
      { params: { projectId }, body: { email: "nope@test.com", role: "member" } },
      createMockRes(),
      next
    );
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);

    const userId = new mongoose.Types.ObjectId();
    const membership = { project: projectId, user: userId, role: "project_admin" };
    User.findOne.mockResolvedValueOnce({ _id: userId });
    ProjectMember.findOne.mockResolvedValueOnce(null);
    ProjectMember.create.mockResolvedValueOnce(membership);

    const res = createMockRes();
    addMemberToProject(
      {
        params: { projectId },
        body: { email: "KABIR@TEST.COM", role: "project_admin" },
      },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(User.findOne).toHaveBeenCalledWith({ email: "kabir@test.com" });
    expect(ProjectMember.create).toHaveBeenCalledWith(
      expect.objectContaining({
        user: userId,
        project: new mongoose.Types.ObjectId(projectId),
        role: "project_admin",
      })
    );
    expect(res.status).toHaveBeenCalledWith(201);

    // Reject duplicate invite with 409 Conflict instead of overwriting role
    User.findOne.mockResolvedValueOnce({ _id: userId });
    ProjectMember.findOne.mockResolvedValueOnce({ role: "admin" });
    const nextDup = vi.fn();
    addMemberToProject(
      {
        params: { projectId },
        body: { email: "admin@test.com", role: "member" },
      },
      createMockRes(),
      nextDup
    );
    await flushAsync();
    expect(nextDup.mock.calls[0][0].statusCode).toBe(409);
    expect(nextDup.mock.calls[0][0].message).toContain("already a member");

    // Handle concurrent duplicate-key 11000 race with 409 Conflict
    User.findOne.mockResolvedValueOnce({ _id: userId });
    ProjectMember.findOne.mockResolvedValueOnce(null);
    const dupErr = new Error("E11000 duplicate key");
    dupErr.code = 11000;
    ProjectMember.create.mockRejectedValueOnce(dupErr);
    const nextRace = vi.fn();
    addMemberToProject(
      {
        params: { projectId },
        body: { email: "race@test.com", role: "member" },
      },
      createMockRes(),
      nextRace
    );
    await flushAsync();
    expect(nextRace.mock.calls[0][0].statusCode).toBe(409);
  });

  it("getProjectMembers throws 404 if project missing and aggregates members when present", async () => {
    const projectId = oid();
    Project.findById.mockResolvedValueOnce(null);
    const next = vi.fn();
    getProjectMembers({ params: { projectId } }, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);

    const members = [{ user: { username: "ananya" }, role: "admin" }];
    Project.findById.mockResolvedValueOnce({ _id: projectId });
    ProjectMember.countDocuments.mockResolvedValueOnce(1);
    ProjectMember.aggregate.mockResolvedValueOnce(members);
    const res = createMockRes();
    getProjectMembers({ params: { projectId }, query: {} }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    const pipeline = ProjectMember.aggregate.mock.calls[0][0];
    expect(pipeline).toEqual(
      expect.arrayContaining([{ $sort: { createdAt: 1, _id: 1 } }])
    );
    expect(res.json.mock.calls[0][0].data).toEqual(members);
    expect(res.json.mock.calls[0][0].pagination).toEqual({
      page: 1,
      limit: 50,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    });
  });

  it("updateMemberRole validates userId (400), role (400), member existence (404), prevents demoting last admin (400), and updates (200)", async () => {
    const projectId = oid();
    const nextBadId = vi.fn();
    updateMemberRole(
      { params: { projectId, userId: "bad" }, body: { newRole: "member" } },
      createMockRes(),
      nextBadId
    );
    await flushAsync();
    expect(nextBadId.mock.calls[0][0].statusCode).toBe(400);

    const userId = oid();
    const nextBadRole = vi.fn();
    updateMemberRole(
      { params: { projectId, userId }, body: { newRole: "superadmin" } },
      createMockRes(),
      nextBadRole
    );
    await flushAsync();
    expect(nextBadRole.mock.calls[0][0].statusCode).toBe(400);

    ProjectMember.findOne.mockResolvedValueOnce(null);
    const nextNotFound = vi.fn();
    updateMemberRole(
      { params: { projectId, userId }, body: { newRole: "member" } },
      createMockRes(),
      nextNotFound
    );
    await flushAsync();
    expect(nextNotFound.mock.calls[0][0].statusCode).toBe(404);

    ProjectMember.findOne.mockResolvedValueOnce({ role: "admin" });
    ProjectMember.countDocuments.mockResolvedValueOnce(1);
    const nextLastAdmin = vi.fn();
    updateMemberRole(
      { params: { projectId, userId }, body: { newRole: "member" } },
      createMockRes(),
      nextLastAdmin
    );
    await flushAsync();
    expect(nextLastAdmin.mock.calls[0][0].statusCode).toBe(400);
    expect(nextLastAdmin.mock.calls[0][0].message).toContain(
      "last remaining project admin"
    );

    const updated = { role: "member" };
    ProjectMember.findOne.mockResolvedValueOnce({ role: "admin" });
    ProjectMember.countDocuments.mockResolvedValueOnce(2);
    ProjectMember.findOneAndUpdate.mockResolvedValueOnce(updated);
    const res = createMockRes();
    updateMemberRole(
      { params: { projectId, userId }, body: { newRole: "member" } },
      res,
      vi.fn()
    );
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(updated);
  });

  it("deleteMember validates userId (400), handles missing (404), prevents removing last admin (400), deletes member, and clears assignedTo", async () => {
    const projectId = oid();
    const nextBadId = vi.fn();
    deleteMember({ params: { projectId, userId: "bad" } }, createMockRes(), nextBadId);
    await flushAsync();
    expect(nextBadId.mock.calls[0][0].statusCode).toBe(400);

    const userId = oid();
    ProjectMember.findOne.mockResolvedValueOnce(null);
    const nextNotFound = vi.fn();
    deleteMember({ params: { projectId, userId } }, createMockRes(), nextNotFound);
    await flushAsync();
    expect(nextNotFound.mock.calls[0][0].statusCode).toBe(404);

    ProjectMember.findOne.mockResolvedValueOnce({ role: "admin" });
    ProjectMember.countDocuments.mockResolvedValueOnce(1);
    const nextLastAdmin = vi.fn();
    deleteMember({ params: { projectId, userId } }, createMockRes(), nextLastAdmin);
    await flushAsync();
    expect(nextLastAdmin.mock.calls[0][0].statusCode).toBe(400);
    expect(nextLastAdmin.mock.calls[0][0].message).toContain(
      "last remaining project admin"
    );

    const removed = { project: projectId, user: userId, role: "member" };
    ProjectMember.findOne.mockResolvedValueOnce({ role: "member" });
    ProjectMember.findOneAndDelete.mockResolvedValueOnce(removed);
    Task.updateMany.mockResolvedValueOnce({ modifiedCount: 2 });
    const res = createMockRes();
    deleteMember({ params: { projectId, userId } }, res, vi.fn());
    await flushAsync();
    expect(Task.updateMany).toHaveBeenCalledWith(
      {
        project: new mongoose.Types.ObjectId(projectId),
        assignedTo: new mongoose.Types.ObjectId(userId),
      },
      { $unset: { assignedTo: "" } }
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
