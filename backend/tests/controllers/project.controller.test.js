import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/models/user.models.js", () => ({
  User: { findOne: vi.fn() },
}));
vi.mock("../../src/models/project.models.js", () => ({
  Project: {
    findById: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
    findByIdAndUpdate: vi.fn(),
    findByIdAndDelete: vi.fn(),
  },
}));
vi.mock("../../src/models/projectmember.models.js", () => ({
  ProjectMember: {
    aggregate: vi.fn(),
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findOneAndDelete: vi.fn(),
    deleteMany: vi.fn(),
  },
}));
vi.mock("../../src/models/task.models.js", () => ({
  Task: { find: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("../../src/models/subtask.models.js", () => ({
  SubTask: { deleteMany: vi.fn() },
}));
vi.mock("../../src/models/note.models.js", () => ({
  ProjectNote: { deleteMany: vi.fn() },
}));

import { User } from "../../src/models/user.models.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { Task } from "../../src/models/task.models.js";
import { SubTask } from "../../src/models/subtask.models.js";
import { ProjectNote } from "../../src/models/note.models.js";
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
  it("getProjects aggregates projects for authenticated user", async () => {
    const userId = oid();
    const list = [{ project: { _id: oid(), name: "Alpha", members: 2 }, role: "admin" }];
    ProjectMember.aggregate.mockResolvedValueOnce(list);
    const res = createMockRes();

    getProjects({ user: { _id: userId } }, res, vi.fn());
    await flushAsync();

    expect(ProjectMember.aggregate).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(list);
  });

  it("getProjectById returns 200 for existing project and 404 when missing", async () => {
    const projectId = oid();
    const proj = { _id: projectId, name: "Alpha" };
    Project.findById.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValueOnce(proj),
    });
    const res = createMockRes();

    getProjectById({ params: { projectId } }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(proj);

    Project.findById.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValueOnce(null),
    });
    const next = vi.fn();
    getProjectById({ params: { projectId } }, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);
  });

  it("createProject rejects duplicate name (409) and creates project + admin membership (201)", async () => {
    const userId = oid();
    Project.findOne.mockResolvedValueOnce({ _id: oid(), name: "Alpha" });
    const nextDup = vi.fn();
    createProject(
      { body: { name: "  Alpha  " }, user: { _id: userId } },
      createMockRes(),
      nextDup
    );
    await flushAsync();
    expect(Project.findOne).toHaveBeenCalledWith({ name: "Alpha" });
    expect(nextDup.mock.calls[0][0].statusCode).toBe(409);

    const createdProj = { _id: new mongoose.Types.ObjectId(), name: "Beta" };
    Project.findOne.mockResolvedValueOnce(null);
    Project.create.mockResolvedValueOnce(createdProj);
    ProjectMember.create.mockResolvedValueOnce({});
    const res = createMockRes();

    createProject(
      { body: { name: "Beta", description: "Desc" }, user: { _id: userId } },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(ProjectMember.create).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "admin",
      })
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].data).toEqual(createdProj);
  });

  it("updateProject updates provided fields only and throws 404 if not found", async () => {
    const projectId = oid();
    const updated = { _id: projectId, name: "New Name" };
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

    Project.findByIdAndUpdate.mockResolvedValueOnce(null);
    const next = vi.fn();
    updateProject({ params: { projectId }, body: {} }, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);
  });

  it("deleteProject throws 404 when missing and cascades deletion to members, tasks, subtasks, and notes", async () => {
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
      select: vi.fn().mockResolvedValueOnce([{ _id: taskId }]),
    });
    ProjectMember.deleteMany.mockResolvedValueOnce({});
    SubTask.deleteMany.mockResolvedValueOnce({});
    Task.deleteMany.mockResolvedValueOnce({});
    ProjectNote.deleteMany.mockResolvedValueOnce({});

    const res = createMockRes();
    deleteProject({ params: { projectId } }, res, vi.fn());
    await flushAsync();

    expect(ProjectMember.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(SubTask.deleteMany).toHaveBeenCalledWith({
      task: { $in: [taskId] },
    });
    expect(Task.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(ProjectNote.deleteMany).toHaveBeenCalledWith({ project: projectId });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("addMemberToProject returns 404 for unknown user email and 201 upsert for known user", async () => {
    const projectId = oid();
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
    ProjectMember.findOneAndUpdate.mockResolvedValueOnce(membership);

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
    expect(ProjectMember.findOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ role: "project_admin" }),
      { new: true, upsert: true }
    );
    expect(res.status).toHaveBeenCalledWith(201);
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
    ProjectMember.aggregate.mockResolvedValueOnce(members);
    const res = createMockRes();
    getProjectMembers({ params: { projectId } }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(members);
  });

  it("updateMemberRole validates userId (400), role (400), member existence (404), and updates (200)", async () => {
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

    ProjectMember.findOneAndUpdate.mockResolvedValueOnce(null);
    const nextNotFound = vi.fn();
    updateMemberRole(
      { params: { projectId, userId }, body: { newRole: "member" } },
      createMockRes(),
      nextNotFound
    );
    await flushAsync();
    expect(nextNotFound.mock.calls[0][0].statusCode).toBe(404);

    const updated = { role: "admin" };
    ProjectMember.findOneAndUpdate.mockResolvedValueOnce(updated);
    const res = createMockRes();
    updateMemberRole(
      { params: { projectId, userId }, body: { newRole: "admin" } },
      res,
      vi.fn()
    );
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(updated);
  });

  it("deleteMember validates userId (400), handles missing member (404), and deletes member (200)", async () => {
    const projectId = oid();
    const nextBadId = vi.fn();
    deleteMember({ params: { projectId, userId: "bad" } }, createMockRes(), nextBadId);
    await flushAsync();
    expect(nextBadId.mock.calls[0][0].statusCode).toBe(400);

    const userId = oid();
    ProjectMember.findOneAndDelete.mockResolvedValueOnce(null);
    const nextNotFound = vi.fn();
    deleteMember({ params: { projectId, userId } }, createMockRes(), nextNotFound);
    await flushAsync();
    expect(nextNotFound.mock.calls[0][0].statusCode).toBe(404);

    const removed = { project: projectId, user: userId };
    ProjectMember.findOneAndDelete.mockResolvedValueOnce(removed);
    const res = createMockRes();
    deleteMember({ params: { projectId, userId } }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
