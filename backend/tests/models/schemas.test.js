import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { Task } from "../../src/models/task.models.js";
import { SubTask } from "../../src/models/subtask.models.js";
import { ProjectNote } from "../../src/models/note.models.js";

const oid = () => new mongoose.Types.ObjectId();

describe("Mongoose schemas (in-memory validation)", () => {
  it("validates Project required fields and trims name/description", () => {
    const invalid = new Project({});
    const err = invalid.validateSync();
    expect(err.errors.name).toBeDefined();
    expect(err.errors.createdBy).toBeDefined();

    const valid = new Project({
      name: "  Core Platform ",
      description: "  Summary ",
      createdBy: oid(),
    });
    expect(valid.validateSync()).toBeUndefined();
    expect(valid.name).toBe("Core Platform");
    expect(valid.description).toBe("Summary");
  });

  it("validates ProjectMember role enum and default member role", () => {
    const memberDefault = new ProjectMember({ user: oid(), project: oid() });
    expect(memberDefault.validateSync()).toBeUndefined();
    expect(memberDefault.role).toBe("member");

    const invalidRole = new ProjectMember({
      user: oid(),
      project: oid(),
      role: "owner",
    });
    expect(invalidRole.validateSync().errors.role).toBeDefined();
  });

  it("validates Task required fields, issueType/priority enums, default status, and attachments", () => {
    const valid = new Task({
      title: "  Write docs ",
      project: oid(),
      assignedBy: oid(),
    });
    expect(valid.validateSync()).toBeUndefined();
    expect(valid.title).toBe("Write docs");
    expect(valid.status).toBe("todo");
    expect(valid.issueType).toBe("task");
    expect(valid.priority).toBe("medium");
    expect(valid.attachments).toEqual([]);

    const badType = new Task({
      title: "Task",
      project: oid(),
      assignedBy: oid(),
      issueType: "invalid_type",
      priority: "invalid_priority",
    });
    const err = badType.validateSync();
    expect(err.errors.issueType).toBeDefined();
    expect(err.errors.priority).toBeDefined();
  });

  it("validates SubTask required fields and defaults isCompleted to false", () => {
    const valid = new SubTask({
      title: "  Check edge cases ",
      task: oid(),
      createdBy: oid(),
    });
    expect(valid.validateSync()).toBeUndefined();
    expect(valid.title).toBe("Check edge cases");
    expect(valid.isCompleted).toBe(false);

    const missing = new SubTask({});
    const err = missing.validateSync();
    expect(err.errors.title).toBeDefined();
    expect(err.errors.task).toBeDefined();
    expect(err.errors.createdBy).toBeDefined();
  });

  it("validates ProjectNote required fields and trims content", () => {
    const valid = new ProjectNote({
      project: oid(),
      createdBy: oid(),
      content: "  Release note ",
    });
    expect(valid.validateSync()).toBeUndefined();
    expect(valid.content).toBe("Release note");

    const missing = new ProjectNote({});
    const err = missing.validateSync();
    expect(err.errors.project).toBeDefined();
    expect(err.errors.createdBy).toBeDefined();
    expect(err.errors.content).toBeDefined();
  });
});
