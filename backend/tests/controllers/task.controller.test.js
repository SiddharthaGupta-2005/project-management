import fs from "fs";
import os from "os";
import path from "path";
import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/models/project.models.js", () => ({
  Project: { findById: vi.fn() },
}));
vi.mock("../../src/models/projectmember.models.js", () => ({
  ProjectMember: { findOne: vi.fn() },
}));
vi.mock("../../src/models/task.models.js", () => ({
  Task: {
    find: vi.fn(),
    countDocuments: vi.fn(),
    create: vi.fn(),
    aggregate: vi.fn(),
    findOne: vi.fn(),
    findOneAndDelete: vi.fn(),
  },
}));
vi.mock("../../src/models/subtask.models.js", () => ({
  SubTask: {
    deleteMany: vi.fn(),
    create: vi.fn(),
    findById: vi.fn(),
    findByIdAndDelete: vi.fn(),
  },
}));
vi.mock("../../src/utils/storage.js", async () => {
  const actual = await vi.importActual("../../src/utils/storage.js");
  return {
    ...actual,
    deleteFilesFromDisk: vi.fn().mockResolvedValue(undefined),
    cleanupRequestFilesSync: vi.fn(),
  };
});

import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { Task } from "../../src/models/task.models.js";
import { SubTask } from "../../src/models/subtask.models.js";
import {
  cleanupRequestFilesSync,
  deleteFilesFromDisk,
} from "../../src/utils/storage.js";
import {
  createSubTask,
  createTask,
  deleteSubTask,
  deleteTask,
  getTaskAttachment,
  getTaskById,
  getTasks,
  updateSubTask,
  updateTask,
} from "../../src/controllers/task.controllers.js";

const oid = () => new mongoose.Types.ObjectId().toString();
const flushAsync = () => new Promise((r) => setTimeout(r, 0));

function createMockRes() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
    setHeader: vi.fn(),
    sendFile: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("task and subtask controllers", () => {
  it("getTasks throws 404 for unknown project and returns paginated populated sorted tasks", async () => {
    const projectId = oid();
    Project.findById.mockResolvedValueOnce(null);
    const next = vi.fn();
    getTasks({ params: { projectId } }, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);

    const tasks = [{ _id: oid(), title: "Task 1" }];
    const limitMock = vi.fn().mockResolvedValueOnce(tasks);
    const skipMock = vi.fn(() => ({ limit: limitMock }));
    const sortMock = vi.fn(() => ({ skip: skipMock }));
    const pop2Mock = vi.fn(() => ({ sort: sortMock }));
    const pop1Mock = vi.fn(() => ({ populate: pop2Mock }));
    Project.findById.mockResolvedValueOnce({ _id: projectId });
    Task.countDocuments.mockResolvedValueOnce(25);
    Task.find.mockReturnValueOnce({ populate: pop1Mock });

    const res = createMockRes();
    getTasks(
      { params: { projectId }, query: { page: "2", limit: "10" } },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(sortMock).toHaveBeenCalledWith({ createdAt: -1 });
    expect(skipMock).toHaveBeenCalledWith(10);
    expect(limitMock).toHaveBeenCalledWith(10);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(tasks);
    expect(res.json.mock.calls[0][0].pagination).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });
  });

  it("createTask throws 404 (cleaning up files) for unknown project and maps uploaded files to protected attachment URLs", async () => {
    const projectId = oid();
    const userId = oid();
    const assigneeId = oid();

    Project.findById.mockResolvedValueOnce(null);
    const next = vi.fn();
    const req404 = {
      params: { projectId },
      body: { title: "X" },
      user: { _id: userId },
      files: [{ path: "/tmp/orphan.txt" }],
    };
    createTask(req404, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);
    expect(cleanupRequestFilesSync).toHaveBeenCalledWith(req404);

    const created = { _id: oid(), title: "Build UI" };
    Project.findById.mockResolvedValueOnce({ _id: projectId });
    Task.create.mockResolvedValueOnce(created);

    const res = createMockRes();
    createTask(
      {
        params: { projectId },
        body: {
          title: "Build UI",
          description: "Kanban view",
          assignedTo: assigneeId,
          status: "todo",
        },
        user: { _id: userId },
        files: [
          { filename: "123-spec.pdf", mimetype: "application/pdf", size: 2048 },
        ],
      },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(Task.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Build UI",
        attachments: [
          {
            url: `/api/v1/tasks/${projectId}/attachments/123-spec.pdf`,
            mimetype: "application/pdf",
            size: 2048,
          },
        ],
      })
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("getTaskById validates taskId (400), handles missing task (404), and returns aggregated task (200)", async () => {
    const projectId = oid();
    const nextBad = vi.fn();
    getTaskById({ params: { projectId, taskId: "bad" } }, createMockRes(), nextBad);
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    const taskId = oid();
    Task.aggregate.mockResolvedValueOnce([]);
    const next404 = vi.fn();
    getTaskById({ params: { projectId, taskId } }, createMockRes(), next404);
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const aggTask = { _id: taskId, title: "Inspect logs", subtasks: [] };
    Task.aggregate.mockResolvedValueOnce([aggTask]);
    const res = createMockRes();
    getTaskById({ params: { projectId, taskId } }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(aggTask);
  });

  it("updateTask supports partial updates, unassigning empty assignedTo, and appending attachments", async () => {
    const projectId = oid();
    const taskId = oid();

    const nextBad = vi.fn();
    updateTask(
      { params: { projectId, taskId: "invalid" }, body: {} },
      createMockRes(),
      nextBad
    );
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    Task.findOne.mockResolvedValueOnce(null);
    const next404 = vi.fn();
    updateTask({ params: { projectId, taskId }, body: {} }, createMockRes(), next404);
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const taskDoc = {
      _id: taskId,
      title: "Old",
      description: "Old desc",
      status: "todo",
      assignedTo: oid(),
      attachments: [{ url: "existing.png", mimetype: "image/png", size: 100 }],
      save: vi.fn().mockResolvedValueOnce(undefined),
    };
    Task.findOne.mockResolvedValueOnce(taskDoc);
    const res = createMockRes();
    updateTask(
      {
        params: { projectId, taskId },
        body: { title: "Updated", status: "done", assignedTo: "" },
        files: [{ filename: "added.png", mimetype: "image/png", size: 512 }],
        protocol: "https",
        get: vi.fn(() => "api.test"),
      },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(taskDoc.title).toBe("Updated");
    expect(taskDoc.status).toBe("done");
    expect(taskDoc.assignedTo).toBeUndefined();
    expect(taskDoc.attachments).toHaveLength(2);
    expect(taskDoc.attachments[1].url).toBe(
      `/api/v1/tasks/${projectId}/attachments/added.png`
    );
    expect(taskDoc.save).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("deleteTask validates id, handles 404, removes child subtasks, and deletes attachment files from disk", async () => {
    const projectId = oid();
    const taskId = oid();

    const nextBad = vi.fn();
    deleteTask({ params: { projectId, taskId: "bad" } }, createMockRes(), nextBad);
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    Task.findOneAndDelete.mockResolvedValueOnce(null);
    const next404 = vi.fn();
    deleteTask({ params: { projectId, taskId } }, createMockRes(), next404);
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const deleted = {
      _id: new mongoose.Types.ObjectId(taskId),
      attachments: [
        { url: `/api/v1/tasks/${projectId}/attachments/123-spec.pdf` },
      ],
    };
    Task.findOneAndDelete.mockResolvedValueOnce(deleted);
    SubTask.deleteMany.mockResolvedValueOnce({});
    const res = createMockRes();
    deleteTask({ params: { projectId, taskId } }, res, vi.fn());
    await flushAsync();

    expect(SubTask.deleteMany).toHaveBeenCalledWith({ task: deleted._id });
    expect(deleteFilesFromDisk).toHaveBeenCalledWith([
      `/api/v1/tasks/${projectId}/attachments/123-spec.pdf`,
    ]);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  describe("getTaskAttachment", () => {
    it("validates projectId (400), filename traversal (400), project (404), membership (403), task match (404), disk existence (404), and streams file (200)", async () => {
      const projectId = oid();
      const userId = oid();

      const nextBadProj = vi.fn();
      getTaskAttachment(
        { params: { projectId: "bad", filename: "a.png" }, user: { _id: userId } },
        createMockRes(),
        nextBadProj
      );
      await flushAsync();
      expect(nextBadProj.mock.calls[0][0].statusCode).toBe(400);

      const nextBadFile = vi.fn();
      getTaskAttachment(
        { params: { projectId, filename: "../secret.txt" }, user: { _id: userId } },
        createMockRes(),
        nextBadFile
      );
      await flushAsync();
      expect(nextBadFile.mock.calls[0][0].statusCode).toBe(400);

      Project.findById.mockResolvedValueOnce(null);
      const nextNoProj = vi.fn();
      getTaskAttachment(
        { params: { projectId, filename: "123-spec.pdf" }, user: { _id: userId } },
        createMockRes(),
        nextNoProj
      );
      await flushAsync();
      expect(nextNoProj.mock.calls[0][0].statusCode).toBe(404);

      Project.findById.mockResolvedValueOnce({ _id: projectId });
      ProjectMember.findOne.mockResolvedValueOnce(null);
      const nextNonMember = vi.fn();
      getTaskAttachment(
        { params: { projectId, filename: "123-spec.pdf" }, user: { _id: userId } },
        createMockRes(),
        nextNonMember
      );
      await flushAsync();
      expect(nextNonMember.mock.calls[0][0].statusCode).toBe(403);

      Project.findById.mockResolvedValueOnce({ _id: projectId });
      ProjectMember.findOne.mockResolvedValueOnce({ role: "member" });
      Task.find.mockReturnValueOnce({
        select: vi.fn().mockResolvedValueOnce([]),
      });
      const nextNotInTasks = vi.fn();
      getTaskAttachment(
        { params: { projectId, filename: "123-spec.pdf" }, user: { _id: userId } },
        createMockRes(),
        nextNotInTasks
      );
      await flushAsync();
      expect(nextNotInTasks.mock.calls[0][0].statusCode).toBe(404);

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-att-"));
      try {
        process.env.UPLOAD_DIR = tmpDir;

        // Missing on disk -> 404
        Project.findById.mockResolvedValueOnce({ _id: projectId });
        ProjectMember.findOne.mockResolvedValueOnce({ role: "member" });
        Task.find.mockReturnValueOnce({
          select: vi.fn().mockResolvedValueOnce([
            {
              attachments: [
                {
                  url: `/api/v1/tasks/${projectId}/attachments/123-spec.pdf`,
                  mimetype: "application/pdf",
                },
              ],
            },
          ]),
        });
        const nextMissingDisk = vi.fn();
        getTaskAttachment(
          { params: { projectId, filename: "123-spec.pdf" }, user: { _id: userId } },
          createMockRes(),
          nextMissingDisk
        );
        await flushAsync();
        expect(nextMissingDisk.mock.calls[0][0].statusCode).toBe(404);

        // Present on disk -> 200 sendFile with security headers
        const diskPath = path.join(tmpDir, "123-spec.pdf");
        fs.writeFileSync(diskPath, "PDFDATA");
        Project.findById.mockResolvedValueOnce({ _id: projectId });
        ProjectMember.findOne.mockResolvedValueOnce({ role: "member" });
        Task.find.mockReturnValueOnce({
          select: vi.fn().mockResolvedValueOnce([
            {
              attachments: [
                {
                  url: `/api/v1/tasks/${projectId}/attachments/123-spec.pdf`,
                  mimetype: "application/pdf",
                },
              ],
            },
          ]),
        });
        const res = createMockRes();
        getTaskAttachment(
          { params: { projectId, filename: "123-spec.pdf" }, user: { _id: userId } },
          res,
          vi.fn()
        );
        await flushAsync();
        expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "application/pdf");
        expect(res.setHeader).toHaveBeenCalledWith(
          "Content-Disposition",
          'inline; filename="123-spec.pdf"'
        );
        expect(res.setHeader).toHaveBeenCalledWith(
          "X-Content-Type-Options",
          "nosniff"
        );
        expect(res.sendFile).toHaveBeenCalledWith(diskPath);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  it("createSubTask verifies task belongs to project and creates subtask", async () => {
    const projectId = oid();
    const taskId = oid();
    const userId = oid();

    const nextBad = vi.fn();
    createSubTask(
      { params: { projectId, taskId: "bad" }, body: { title: "Sub" }, user: { _id: userId } },
      createMockRes(),
      nextBad
    );
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    Task.findOne.mockResolvedValueOnce(null);
    const next404 = vi.fn();
    createSubTask(
      { params: { projectId, taskId }, body: { title: "Sub" }, user: { _id: userId } },
      createMockRes(),
      next404
    );
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const taskDoc = { _id: new mongoose.Types.ObjectId(taskId) };
    const created = { _id: oid(), title: "Sub", isCompleted: false };
    Task.findOne.mockResolvedValueOnce(taskDoc);
    SubTask.create.mockResolvedValueOnce(created);
    const res = createMockRes();
    createSubTask(
      { params: { projectId, taskId }, body: { title: "Sub" }, user: { _id: userId } },
      res,
      vi.fn()
    );
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].data).toEqual(created);
  });

  describe("updateSubTask", () => {
    it("rejects invalid subTaskId (400) and subtasks outside the project (404)", async () => {
      const projectId = oid();
      const subTaskId = oid();

      const nextBad = vi.fn();
      updateSubTask(
        { params: { projectId, subTaskId: "bad" }, body: {}, user: { role: "admin" } },
        createMockRes(),
        nextBad
      );
      await flushAsync();
      expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

      SubTask.findById.mockReturnValueOnce({
        populate: vi.fn().mockResolvedValueOnce({
          _id: subTaskId,
          task: { project: oid() },
        }),
      });
      const nextWrongProj = vi.fn();
      updateSubTask(
        { params: { projectId, subTaskId }, body: { isCompleted: true }, user: { role: "member" } },
        createMockRes(),
        nextWrongProj
      );
      await flushAsync();
      expect(nextWrongProj.mock.calls[0][0].statusCode).toBe(404);
    });

    it("forbids member from editing subtask title (403) while allowing isCompleted toggle (200)", async () => {
      const projectId = oid();
      const subTaskId = oid();
      const subTaskDoc = {
        _id: subTaskId,
        title: "Original",
        isCompleted: false,
        task: { project: { toString: () => projectId } },
        save: vi.fn().mockResolvedValue(undefined),
      };

      SubTask.findById.mockReturnValueOnce({
        populate: vi.fn().mockResolvedValueOnce(subTaskDoc),
      });
      const next403 = vi.fn();
      updateSubTask(
        {
          params: { projectId, subTaskId },
          body: { title: "Renamed" },
          user: { role: "member" },
        },
        createMockRes(),
        next403
      );
      await flushAsync();
      expect(next403.mock.calls[0][0].statusCode).toBe(403);

      SubTask.findById.mockReturnValueOnce({
        populate: vi.fn().mockResolvedValueOnce(subTaskDoc),
      });
      const resToggle = createMockRes();
      updateSubTask(
        {
          params: { projectId, subTaskId },
          body: { isCompleted: true },
          user: { role: "member" },
        },
        resToggle,
        vi.fn()
      );
      await flushAsync();
      expect(subTaskDoc.isCompleted).toBe(true);
      expect(resToggle.status).toHaveBeenCalledWith(200);
    });

    it("allows project_admin to update both subtask title and completion", async () => {
      const projectId = oid();
      const subTaskId = oid();
      const subTaskDoc = {
        _id: subTaskId,
        title: "Old",
        isCompleted: false,
        task: { project: { toString: () => projectId } },
        save: vi.fn().mockResolvedValueOnce(undefined),
      };
      SubTask.findById.mockReturnValueOnce({
        populate: vi.fn().mockResolvedValueOnce(subTaskDoc),
      });

      const res = createMockRes();
      updateSubTask(
        {
          params: { projectId, subTaskId },
          body: { title: "New Title", isCompleted: true },
          user: { role: "project_admin" },
        },
        res,
        vi.fn()
      );
      await flushAsync();

      expect(subTaskDoc.title).toBe("New Title");
      expect(subTaskDoc.isCompleted).toBe(true);
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  it("deleteSubTask checks project ownership and deletes matching subtask", async () => {
    const projectId = oid();
    const subTaskId = oid();

    const nextBad = vi.fn();
    deleteSubTask({ params: { projectId, subTaskId: "bad" } }, createMockRes(), nextBad);
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    SubTask.findById.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValueOnce(null),
    });
    const next404 = vi.fn();
    deleteSubTask({ params: { projectId, subTaskId } }, createMockRes(), next404);
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const subTaskDoc = {
      _id: subTaskId,
      task: { project: { toString: () => projectId } },
    };
    SubTask.findById.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValueOnce(subTaskDoc),
    });
    SubTask.findByIdAndDelete.mockResolvedValueOnce(subTaskDoc);
    const res = createMockRes();
    deleteSubTask({ params: { projectId, subTaskId } }, res, vi.fn());
    await flushAsync();
    expect(SubTask.findByIdAndDelete).toHaveBeenCalledWith(subTaskId);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
