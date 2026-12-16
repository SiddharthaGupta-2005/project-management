import { describe, expect, it } from "vitest";
import {
  canManageMembers,
  canManageNotes,
  canManageProject,
  canManageSubtaskStructure,
  canManageTasks,
  ROLE_LABELS,
  STATUS_LABELS,
  TASK_STATUS_META,
  TaskStatusEnum,
  UserRolesEnum,
} from "../../src/utils/constants.js";

describe("frontend constants and RBAC helpers", () => {
  it("defines roles, statuses, and display labels consistently", () => {
    expect(UserRolesEnum).toEqual({
      ADMIN: "admin",
      PROJECT_ADMIN: "project_admin",
      MEMBER: "member",
    });
    expect(ROLE_LABELS).toEqual({
      admin: "Admin",
      project_admin: "Project Admin",
      member: "Member",
    });
    expect(TaskStatusEnum).toEqual({
      TODO: "todo",
      IN_PROGRESS: "in_progress",
      DONE: "done",
    });
    expect(TASK_STATUS_META).toHaveLength(3);
    expect(STATUS_LABELS).toEqual({
      todo: "To Do",
      in_progress: "In Progress",
      done: "Done",
    });
  });

  it("grants admin-only capabilities strictly to admin role", () => {
    for (const fn of [canManageProject, canManageMembers, canManageNotes]) {
      expect(fn("admin")).toBe(true);
      expect(fn("project_admin")).toBe(false);
      expect(fn("member")).toBe(false);
      expect(fn(undefined)).toBe(false);
    }
  });

  it("grants task and subtask structure management to admin and project_admin only", () => {
    for (const fn of [canManageTasks, canManageSubtaskStructure]) {
      expect(fn("admin")).toBe(true);
      expect(fn("project_admin")).toBe(true);
      expect(fn("member")).toBe(false);
      expect(fn("unknown")).toBe(false);
    }
  });
});
