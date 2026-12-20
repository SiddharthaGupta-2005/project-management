import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/models/project.models.js", () => ({
  Project: { findById: vi.fn() },
}));
vi.mock("../../src/models/note.models.js", () => ({
  ProjectNote: {
    find: vi.fn(),
    countDocuments: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findOneAndDelete: vi.fn(),
  },
}));

import { Project } from "../../src/models/project.models.js";
import { ProjectNote } from "../../src/models/note.models.js";
import {
  createNote,
  deleteNote,
  getNoteById,
  getNotes,
  updateNote,
} from "../../src/controllers/note.controllers.js";

const oid = () => new mongoose.Types.ObjectId().toString();
const flushAsync = () => new Promise((r) => setTimeout(r, 0));

function createMockRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

describe("note controllers", () => {
  it("getNotes throws 404 when project is missing and returns paginated sorted notes", async () => {
    const projectId = oid();
    Project.findById.mockResolvedValueOnce(null);
    const next = vi.fn();
    getNotes({ params: { projectId } }, createMockRes(), next);
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);

    const notes = [{ _id: oid(), content: "Architecture spec" }];
    const leanMock = vi.fn().mockResolvedValueOnce(notes);
    const limitMock = vi.fn(() => ({ lean: leanMock }));
    const skipMock = vi.fn(() => ({ limit: limitMock }));
    const sortMock = vi.fn(() => ({ skip: skipMock }));
    Project.findById.mockResolvedValueOnce({ _id: projectId });
    ProjectNote.countDocuments.mockResolvedValueOnce(12);
    ProjectNote.find.mockReturnValueOnce({
      populate: vi.fn(() => ({ sort: sortMock })),
    });

    const res = createMockRes();
    getNotes(
      { params: { projectId }, query: { page: "2", limit: "5" } },
      res,
      vi.fn()
    );
    await flushAsync();

    expect(sortMock).toHaveBeenCalledWith({ createdAt: -1 });
    expect(skipMock).toHaveBeenCalledWith(5);
    expect(limitMock).toHaveBeenCalledWith(5);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(notes);
    expect(res.json.mock.calls[0][0].pagination).toEqual({
      page: 2,
      limit: 5,
      total: 12,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });
  });

  it("getNoteById validates noteId (400), handles missing note (404), and fetches populated note (200)", async () => {
    const projectId = oid();
    const nextBad = vi.fn();
    getNoteById({ params: { projectId, noteId: "bad" } }, createMockRes(), nextBad);
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    const noteId = oid();
    ProjectNote.findOne.mockReturnValueOnce({
      populate: vi.fn(() => ({
        lean: vi.fn().mockResolvedValueOnce(null),
      })),
    });
    const next404 = vi.fn();
    getNoteById({ params: { projectId, noteId } }, createMockRes(), next404);
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const note = { _id: noteId, content: "Checklist" };
    ProjectNote.findOne.mockReturnValueOnce({
      populate: vi.fn(() => ({
        lean: vi.fn().mockResolvedValueOnce(note),
      })),
    });
    const res = createMockRes();
    getNoteById({ params: { projectId, noteId } }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(note);
  });

  it("createNote throws 404 for unknown project and returns populated note on 201", async () => {
    const projectId = oid();
    const userId = oid();

    Project.findById.mockResolvedValueOnce(null);
    const next = vi.fn();
    createNote(
      { params: { projectId }, body: { content: "Note" }, user: { _id: userId } },
      createMockRes(),
      next
    );
    await flushAsync();
    expect(next.mock.calls[0][0].statusCode).toBe(404);

    const noteId = oid();
    const populated = { _id: noteId, content: "Note", createdBy: { username: "ananya" } };
    Project.findById.mockResolvedValueOnce({ _id: projectId });
    ProjectNote.create.mockResolvedValueOnce({ _id: noteId });
    ProjectNote.findById.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValueOnce(populated),
    });

    const res = createMockRes();
    createNote(
      { params: { projectId }, body: { content: "Note" }, user: { _id: userId } },
      res,
      vi.fn()
    );
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].data).toEqual(populated);
  });

  it("updateNote validates noteId (400), handles missing note (404), and updates note (200)", async () => {
    const projectId = oid();
    const noteId = oid();

    const nextBad = vi.fn();
    updateNote(
      { params: { projectId, noteId: "bad" }, body: { content: "Updated" } },
      createMockRes(),
      nextBad
    );
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    ProjectNote.findOneAndUpdate.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValueOnce(null),
    });
    const next404 = vi.fn();
    updateNote(
      { params: { projectId, noteId }, body: { content: "Updated" } },
      createMockRes(),
      next404
    );
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const updated = { _id: noteId, content: "Updated" };
    ProjectNote.findOneAndUpdate.mockReturnValueOnce({
      populate: vi.fn().mockResolvedValueOnce(updated),
    });
    const res = createMockRes();
    updateNote(
      { params: { projectId, noteId }, body: { content: "Updated" } },
      res,
      vi.fn()
    );
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(updated);
  });

  it("deleteNote validates noteId (400), handles missing note (404), and deletes note (200)", async () => {
    const projectId = oid();
    const noteId = oid();

    const nextBad = vi.fn();
    deleteNote({ params: { projectId, noteId: "bad" } }, createMockRes(), nextBad);
    await flushAsync();
    expect(nextBad.mock.calls[0][0].statusCode).toBe(400);

    ProjectNote.findOneAndDelete.mockResolvedValueOnce(null);
    const next404 = vi.fn();
    deleteNote({ params: { projectId, noteId } }, createMockRes(), next404);
    await flushAsync();
    expect(next404.mock.calls[0][0].statusCode).toBe(404);

    const deleted = { _id: noteId };
    ProjectNote.findOneAndDelete.mockResolvedValueOnce(deleted);
    const res = createMockRes();
    deleteNote({ params: { projectId, noteId } }, res, vi.fn());
    await flushAsync();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(deleted);
  });
});
