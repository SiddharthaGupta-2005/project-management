import { describe, expect, it } from "vitest";
import {
  canCreateOrEditIssues,
  canDeleteIssue,
  canManageMembers,
  canManageNotes,
  canManageProject,
  canManageSprints,
  canManageSubtaskStructure,
  canManageTasks,
  canManageVersionsAndComponents,
  canManageWorkflow,
  ISSUE_PRIORITIES,
  ISSUE_TYPES,
  LINK_TYPES,
  ROLE_LABELS,
  STATUS_CATEGORIES,
  STATUS_LABELS,
  TASK_STATUS_META,
  TaskStatusEnum,
  UserRolesEnum,
} from "../../src/utils/constants.js";

describe("frontend constants and RBAC helpers", () => {
  it("defines roles, statuses, and Jira metadata consistently", () => {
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
    expect(STATUS_LABELS).toMatchObject({
      todo: "To Do",
      in_progress: "In Progress",
      in_review: "In Review",
      done: "Done",
    });
    expect(ISSUE_TYPES.map((t) => t.key)).toEqual([
      "epic",
      "story",
      "task",
      "bug",
      "subtask",
    ]);
    expect(ISSUE_PRIORITIES.map((p) => p.key)).toEqual([
      "highest",
      "high",
      "medium",
      "low",
      "lowest",
    ]);
    expect(STATUS_CATEGORIES.map((c) => c.key)).toEqual([
      "todo",
      "in_progress",
      "done",
    ]);
    expect(LINK_TYPES.length).toBeGreaterThanOrEqual(5);
  });

  it("grants admin-only capabilities strictly to admin role", () => {
    for (const fn of [
      canManageProject,
      canManageWorkflow,
      canManageMembers,
      canManageNotes,
    ]) {
      expect(fn("admin")).toBe(true);
      expect(fn("project_admin")).toBe(false);
      expect(fn("member")).toBe(false);
      expect(fn(undefined)).toBe(false);
    }
  });

  it("grants deleteIssue, sprints, and versions/components to admin and project_admin only", () => {
    for (const fn of [
      canDeleteIssue,
      canManageSprints,
      canManageVersionsAndComponents,
    ]) {
      expect(fn("admin")).toBe(true);
      expect(fn("project_admin")).toBe(true);
      expect(fn("member")).toBe(false);
      expect(fn("unknown")).toBe(false);
    }
  });

  it("grants issue creation/editing and subtask management to all known project roles including member", () => {
    for (const fn of [
      canCreateOrEditIssues,
      canManageTasks,
      canManageSubtaskStructure,
    ]) {
      expect(fn("admin")).toBe(true);
      expect(fn("project_admin")).toBe(true);
      expect(fn("member")).toBe(true);
      expect(fn("unknown")).toBe(false);
      expect(fn(undefined)).toBe(false);
    }
  });
});
