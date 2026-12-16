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
        status: "archived",
      });

      expect(ok.isValid).toBe(true);
      expect(bad.errors).toEqual([
        { path: "title", msg: "Task title is required" },
        { path: "assignedTo", msg: "assignedTo must be a valid user ID" },
        {
          path: "status",
          msg: "Status must be one of: todo, in_progress, done",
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
        status: "blocked",
      });

      expect(okPartial.isValid).toBe(true);
      expect(bad.errors).toEqual([
        { path: "title", msg: "Task title cannot be empty" },
        { path: "assignedTo", msg: "assignedTo must be a valid user ID" },
        {
          path: "status",
          msg: "Status must be one of: todo, in_progress, done",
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
  });
});
