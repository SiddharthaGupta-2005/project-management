import { describe, expect, it } from "vitest";
import {
  AvailableTaskStatuses,
  AvailableUserRoles,
  TaskStatusEnum,
  USER_TEMPORARY_TOKEN_EXPIRY,
  UserRolesEnum,
} from "../../src/utils/constants.js";

describe("constants", () => {
  it("defines expected user roles enum and values list", () => {
    expect(UserRolesEnum).toEqual({
      ADMIN: "admin",
      PROJECT_ADMIN: "project_admin",
      MEMBER: "member",
    });
    expect(AvailableUserRoles).toEqual(["admin", "project_admin", "member"]);
  });

  it("defines expected task statuses enum and values list", () => {
    expect(TaskStatusEnum).toEqual({
      TODO: "todo",
      IN_PROGRESS: "in_progress",
      DONE: "done",
    });
    expect(AvailableTaskStatuses).toEqual(["todo", "in_progress", "done"]);
  });

  it("sets temporary token expiry to 20 minutes in milliseconds", () => {
    expect(USER_TEMPORARY_TOKEN_EXPIRY).toBe(20 * 60 * 1000);
  });
});
