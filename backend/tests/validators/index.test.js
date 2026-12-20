import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { validationResult } from "express-validator";
import {
  addMemberToProjectValidator,
  createNoteValidator,
  createProjectValidator,
  createSubTaskValidator,
  createTaskValidator,
  updateMemberRoleValidator,
  updateNoteValidator,
  updateProjectValidator,
  updateSubTaskValidator,
  updateTaskValidator,
  userChangeCurrentPasswordValidator,
  userForgotPasswordValidator,
  userLoginValidator,
  userRegisterValidator,
  userResetForgotPasswordValidator,
} from "../../src/validators/index.js";

async function runValidator(chains, body) {
  const req = { body };
  for (const chain of chains) {
    await chain.run(req);
  }
  const result = validationResult(req);
  return {
    isValid: result.isEmpty(),
    errors: result.array().map((e) => ({ path: e.path, msg: e.msg })),
    body: req.body,
  };
}

describe("express-validator chains", () => {
  describe("userRegisterValidator", () => {
    it("accepts valid registration payload and trims fields", async () => {
      const res = await runValidator(userRegisterValidator(), {
        email: "  user@example.com  ",
        username: " ananya ",
        password: "secret123",
        fullName: "  Ananya Rao ",
      });
      expect(res.isValid).toBe(true);
      expect(res.body.email).toBe("user@example.com");
      expect(res.body.fullName).toBe("Ananya Rao");
    });

    it("rejects invalid email, uppercase/short username, and short password", async () => {
      const res = await runValidator(userRegisterValidator(), {
        email: "not-an-email",
        username: "An",
        password: "123",
      });
      expect(res.isValid).toBe(false);
      expect(res.errors).toEqual(
        expect.arrayContaining([
          { path: "email", msg: "Email is invalid" },
          { path: "username", msg: "Username must be in lowercase" },
          {
            path: "username",
            msg: "Username must be at least 3 characters long",
          },
          {
            path: "password",
            msg: "Password must be at least 6 characters long",
          },
        ])
      );
    });

    it("preserves leading/trailing spaces on registration password and enforces 72 UTF-8 byte cap", async () => {
      const padded = await runValidator(userRegisterValidator(), {
        email: "user@example.com",
        username: "ananya",
        password: "  secret123  ",
      });
      expect(padded.isValid).toBe(true);
      expect(padded.body.password).toBe("  secret123  ");

      const tooManyBytes = await runValidator(userRegisterValidator(), {
        email: "user@example.com",
        username: "ananya",
        password: "é".repeat(37), // 74 UTF-8 bytes (< 128 chars)
      });
      expect(tooManyBytes.isValid).toBe(false);
      expect(tooManyBytes.errors).toEqual(
        expect.arrayContaining([
          { path: "password", msg: "Password must be at most 72 UTF-8 bytes" },
        ])
      );
    });
  });

  describe("userLoginValidator", () => {
    it("accepts email + password or username + password", async () => {
      const emailLogin = await runValidator(userLoginValidator(), {
        email: "ananya@example.com",
        password: "password123",
      });
      const usernameLogin = await runValidator(userLoginValidator(), {
        username: "ananya",
        password: "password123",
      });

      expect(emailLogin.isValid).toBe(true);
      expect(usernameLogin.isValid).toBe(true);
    });

    it("rejects missing password and invalid email when provided", async () => {
      const res = await runValidator(userLoginValidator(), {
        email: "bad-email",
        password: "",
      });
      expect(res.isValid).toBe(false);
      expect(res.errors).toEqual(
        expect.arrayContaining([
          { path: "email", msg: "Email is invalid" },
          { path: "password", msg: "Password is required" },
        ])
      );
    });

    it("rejects non-string injection payloads on login", async () => {
      const res = await runValidator(userLoginValidator(), {
        email: { $ne: "" },
        username: 12345,
        password: { $gt: "" },
      });
      expect(res.isValid).toBe(false);
      expect(res.errors).toEqual(
        expect.arrayContaining([
          { path: "email", msg: "Email must be a string" },
          { path: "username", msg: "Username must be a string" },
          { path: "password", msg: "Password must be a string" },
        ])
      );
    });
  });

  describe("password validators", () => {
    it("validates change current password rules", async () => {
      const ok = await runValidator(userChangeCurrentPasswordValidator(), {
        oldPassword: "oldpass",
        newPassword: "newpassword",
      });
      const bad = await runValidator(userChangeCurrentPasswordValidator(), {
        oldPassword: "",
        newPassword: "123",
      });
      expect(ok.isValid).toBe(true);
      expect(bad.isValid).toBe(false);
      expect(bad.errors).toEqual(
        expect.arrayContaining([
          { path: "oldPassword", msg: "Old password is required" },
          {
            path: "newPassword",
            msg: "New password must be at least 6 characters long",
          },
        ])
      );
    });

    it("validates forgot password email and reset password rules", async () => {
      const okForgot = await runValidator(userForgotPasswordValidator(), {
        email: "meera@example.com",
      });
      const badForgot = await runValidator(userForgotPasswordValidator(), {
        email: "invalid",
      });
      const okReset = await runValidator(userResetForgotPasswordValidator(), {
        newPassword: "newsecret",
      });
      const badReset = await runValidator(userResetForgotPasswordValidator(), {
        newPassword: "short",
      });

      expect(okForgot.isValid).toBe(true);
      expect(badForgot.errors).toEqual([
        { path: "email", msg: "Email is invalid" },
      ]);
      expect(okReset.isValid).toBe(true);
      expect(badReset.errors).toEqual([
        {
          path: "newPassword",
          msg: "New password must be at least 6 characters long",
        },
      ]);
    });

    it("rejects non-string inputs in register and password validators", async () => {
      const regRes = await runValidator(userRegisterValidator(), {
        email: { $ne: "" },
        username: ["ananya"],
        password: 123456,
        fullName: { bad: true },
      });
      const changeRes = await runValidator(userChangeCurrentPasswordValidator(), {
        oldPassword: { $ne: "" },
        newPassword: 123456,
      });
      const forgotRes = await runValidator(userForgotPasswordValidator(), {
        email: { $ne: "" },
      });
      const resetRes = await runValidator(userResetForgotPasswordValidator(), {
        newPassword: { $ne: "" },
      });

      expect(regRes.errors).toEqual(
        expect.arrayContaining([
          { path: "email", msg: "Email must be a string" },
          { path: "username", msg: "Username must be a string" },
          { path: "password", msg: "Password must be a string" },
          { path: "fullName", msg: "Full name must be a string" },
        ])
      );
      expect(changeRes.errors).toEqual(
        expect.arrayContaining([
          { path: "oldPassword", msg: "Old password must be a string" },
          { path: "newPassword", msg: "New password must be a string" },
        ])
      );
      expect(forgotRes.errors).toEqual(
        expect.arrayContaining([{ path: "email", msg: "Email must be a string" }])
      );
      expect(resetRes.errors).toEqual(
        expect.arrayContaining([
          { path: "newPassword", msg: "New password must be a string" },
        ])
      );
    });
  });

  describe("project & member validators", () => {
    it("validates createProjectValidator and updateProjectValidator", async () => {
      const badCreate = await runValidator(createProjectValidator(), {
        name: "   ",
      });
      const okCreate = await runValidator(createProjectValidator(), {
        name: "Core Platform",
        description: "  API service ",
      });
      const badUpdate = await runValidator(updateProjectValidator(), {
        name: "   ",
      });
      const okUpdateDescOnly = await runValidator(updateProjectValidator(), {
        description: "Updated summary",
      });

      expect(badCreate.errors).toEqual([
        { path: "name", msg: "Project name is required" },
      ]);
      expect(okCreate.isValid).toBe(true);
      expect(badUpdate.errors).toEqual([
        { path: "name", msg: "Project name cannot be empty" },
      ]);
      expect(okUpdateDescOnly.isValid).toBe(true);
    });

    it("validates addMemberToProjectValidator and updateMemberRoleValidator", async () => {
      const okAdd = await runValidator(addMemberToProjectValidator(), {
        email: "kabir@example.com",
        role: "project_admin",
      });
      const badAdd = await runValidator(addMemberToProjectValidator(), {
        email: "bad",
        role: "superadmin",
      });
      const okRole = await runValidator(updateMemberRoleValidator(), {
        newRole: "member",
      });
      const badRole = await runValidator(updateMemberRoleValidator(), {
        newRole: "owner",
      });

      expect(okAdd.isValid).toBe(true);
      expect(badAdd.errors).toEqual([
        { path: "email", msg: "Email is invalid" },
        {
          path: "role",
          msg: "Role must be one of: admin, project_admin, member",
        },
      ]);
      expect(okRole.isValid).toBe(true);
      expect(badRole.errors).toEqual([
        {
          path: "newRole",
          msg: "Role must be one of: admin, project_admin, member",
        },
      ]);
    });
  });

  describe("task, subtask, and note validators", () => {
    it("validates createTaskValidator with valid MongoId and status", async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const ok = await runValidator(createTaskValidator(), {
        title: "Ship API tests",
        assignedTo: validId,
        status: "in_progress",
      });
      const bad = await runValidator(createTaskValidator(), {
        title: "",
        assignedTo: "not-a-mongo-id",
        status: "Bad Status!",
      });

      expect(ok.isValid).toBe(true);
      expect(bad.errors).toEqual([
        { path: "title", msg: "Task title is required" },
        { path: "assignedTo", msg: "assignedTo must be a valid user ID" },
        {
          path: "status",
          msg: "Status must be a valid workflow column id",
        },
      ]);
    });

    it("validates updateTaskValidator optional fields and rejects invalid assignedTo/status", async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const okPartial = await runValidator(updateTaskValidator(), {
        status: "done",
        assignedTo: validId,
      });
      const bad = await runValidator(updateTaskValidator(), {
        title: "  ",
        assignedTo: "invalid-id",
        status: "Bad Status!",
      });

      expect(okPartial.isValid).toBe(true);
      expect(bad.errors).toEqual([
        { path: "title", msg: "Task title cannot be empty" },
        { path: "assignedTo", msg: "assignedTo must be a valid user ID" },
        {
          path: "status",
          msg: "Status must be a valid workflow column id",
        },
      ]);
    });

    it("allows empty assignedTo when creating or updating a task (e.g. unassigning)", async () => {
      const createRes = await runValidator(createTaskValidator(), {
        title: "Unassigned task",
        assignedTo: "",
      });
      const updateRes = await runValidator(updateTaskValidator(), {
        title: "Task",
        assignedTo: "",
      });
      expect(createRes.isValid).toBe(true);
      expect(updateRes.isValid).toBe(true);
    });

    it("validates subtask and note validators", async () => {
      const okSubCreate = await runValidator(createSubTaskValidator(), {
        title: "Write specs",
      });
      const badSubCreate = await runValidator(createSubTaskValidator(), {
        title: "   ",
      });
      const okSubUpdate = await runValidator(updateSubTaskValidator(), {
        isCompleted: true,
      });
      const badSubUpdate = await runValidator(updateSubTaskValidator(), {
        title: "",
        isCompleted: "yes",
      });
      const okNoteCreate = await runValidator(createNoteValidator(), {
        content: "Release ready",
      });
      const badNoteUpdate = await runValidator(updateNoteValidator(), {
        content: "   ",
      });

      expect(okSubCreate.isValid).toBe(true);
      expect(badSubCreate.errors).toEqual([
        { path: "title", msg: "Subtask title is required" },
      ]);
      expect(okSubUpdate.isValid).toBe(true);
      expect(badSubUpdate.errors).toEqual([
        { path: "title", msg: "Subtask title cannot be empty" },
        { path: "isCompleted", msg: "isCompleted must be a boolean" },
      ]);
      expect(okNoteCreate.isValid).toBe(true);
      expect(badNoteUpdate.errors).toEqual([
        { path: "content", msg: "Note content is required" },
      ]);
    });

    it("rejects non-string payloads across project, member, task, subtask, and note validators", async () => {
      const createProjArr = await runValidator(createProjectValidator(), {
        name: ["arr1", "arr2"],
        description: { bad: true },
      });
      const createProjObj = await runValidator(createProjectValidator(), {
        name: { $ne: "x" },
      });
      const updateProjArr = await runValidator(updateProjectValidator(), {
        name: ["arr1"],
        description: 123,
      });
      const addMemberArr = await runValidator(addMemberToProjectValidator(), {
        email: ["x@example.com"],
        role: ["admin"],
      });
      const updateRoleObj = await runValidator(updateMemberRoleValidator(), {
        newRole: { $ne: "member" },
      });
      const createTaskArr = await runValidator(createTaskValidator(), {
        title: ["t"],
        description: { $gt: "" },
        assignedTo: ["123"],
        status: ["todo"],
      });
      const updateTaskArr = await runValidator(updateTaskValidator(), {
        title: { $ne: "" },
        description: 99,
        assignedTo: { $ne: "" },
        status: { $ne: "done" },
      });
      const createSubArr = await runValidator(createSubTaskValidator(), {
        title: ["sub"],
      });
      const updateSubObj = await runValidator(updateSubTaskValidator(), {
        title: { bad: 1 },
      });
      const createNoteArr = await runValidator(createNoteValidator(), {
        content: ["c"],
      });
      const updateNoteObj = await runValidator(updateNoteValidator(), {
        content: { $ne: "" },
      });

      expect(createProjArr.isValid).toBe(false);
      expect(createProjArr.errors).toEqual([
        { path: "name", msg: "Project name must be a string" },
        { path: "description", msg: "Project description must be a string" },
      ]);
      expect(createProjObj.isValid).toBe(false);
      expect(createProjObj.errors).toEqual([
        { path: "name", msg: "Project name must be a string" },
      ]);
      expect(updateProjArr.isValid).toBe(false);
      expect(updateProjArr.errors).toEqual([
        { path: "name", msg: "Project name must be a string" },
        { path: "description", msg: "Project description must be a string" },
      ]);
      expect(addMemberArr.isValid).toBe(false);
      expect(addMemberArr.errors).toEqual([
        { path: "email", msg: "Email must be a string" },
        { path: "role", msg: "Role must be a string" },
      ]);
      expect(updateRoleObj.isValid).toBe(false);
      expect(updateRoleObj.errors).toEqual([
        { path: "newRole", msg: "New role must be a string" },
      ]);
      expect(createTaskArr.isValid).toBe(false);
      expect(createTaskArr.errors).toEqual([
        { path: "title", msg: "Task title must be a string" },
        { path: "description", msg: "Task description must be a string" },
        { path: "assignedTo", msg: "assignedTo must be a string" },
        { path: "status", msg: "Status must be a string" },
      ]);
      expect(updateTaskArr.isValid).toBe(false);
      expect(updateTaskArr.errors).toEqual([
        { path: "title", msg: "Task title must be a string" },
        { path: "description", msg: "Task description must be a string" },
        { path: "assignedTo", msg: "assignedTo must be a string" },
        { path: "status", msg: "Status must be a string" },
      ]);
      expect(createSubArr.isValid).toBe(false);
      expect(createSubArr.errors).toEqual([
        { path: "title", msg: "Subtask title must be a string" },
      ]);
      expect(updateSubObj.isValid).toBe(false);
      expect(updateSubObj.errors).toEqual([
        { path: "title", msg: "Subtask title must be a string" },
      ]);
      expect(createNoteArr.isValid).toBe(false);
      expect(createNoteArr.errors).toEqual([
        { path: "content", msg: "Note content must be a string" },
      ]);
      expect(updateNoteObj.isValid).toBe(false);
      expect(updateNoteObj.errors).toEqual([
        { path: "content", msg: "Note content must be a string" },
      ]);
    });
  });
});
