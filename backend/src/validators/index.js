import { body } from "express-validator";
import {
  AvailableTaskStatuses,
  AvailableUserRoles,
} from "../utils/constants.js";

const userRegisterValidator = () => {
  return [
    body("email")
      .isString()
      .withMessage("Email must be a string")
      .trim()
      .notEmpty()
      .withMessage("Email is required")
      .isEmail()
      .withMessage("Email is invalid"),
    body("username")
      .isString()
      .withMessage("Username must be a string")
      .trim()
      .notEmpty()
      .withMessage("Username is required")
      .isLowercase()
      .withMessage("Username must be in lowercase")
      .isLength({ min: 3 })
      .withMessage("Username must be at least 3 characters long"),
    body("password")
      .isString()
      .withMessage("Password must be a string")
      .trim()
      .notEmpty()
      .withMessage("Password is required")
      .isLength({ min: 6 })
      .withMessage("Password must be at least 6 characters long"),
    body("fullName")
      .optional()
      .isString()
      .withMessage("Full name must be a string")
      .trim(),
  ];
};

const userLoginValidator = () => {
  return [
    body("email")
      .optional()
      .isString()
      .withMessage("Email must be a string")
      .trim()
      .isEmail()
      .withMessage("Email is invalid"),
    body("username")
      .optional()
      .isString()
      .withMessage("Username must be a string")
      .trim(),
    body("password")
      .isString()
      .withMessage("Password must be a string")
      .notEmpty()
      .withMessage("Password is required"),
  ];
};

const userChangeCurrentPasswordValidator = () => {
  return [
    body("oldPassword")
      .isString()
      .withMessage("Old password must be a string")
      .notEmpty()
      .withMessage("Old password is required"),
    body("newPassword")
      .isString()
      .withMessage("New password must be a string")
      .notEmpty()
      .withMessage("New password is required")
      .isLength({ min: 6 })
      .withMessage("New password must be at least 6 characters long"),
  ];
};

const userForgotPasswordValidator = () => {
  return [
    body("email")
      .isString()
      .withMessage("Email must be a string")
      .trim()
      .notEmpty()
      .withMessage("Email is required")
      .isEmail()
      .withMessage("Email is invalid"),
  ];
};

const userResetForgotPasswordValidator = () => {
  return [
    body("newPassword")
      .isString()
      .withMessage("New password must be a string")
      .notEmpty()
      .withMessage("New password is required")
      .isLength({ min: 6 })
      .withMessage("New password must be at least 6 characters long"),
  ];
};

const createProjectValidator = () => {
  return [
    body("name")
      .isString()
      .withMessage("Project name must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Project name is required"),
    body("description")
      .optional()
      .isString()
      .withMessage("Project description must be a string")
      .bail()
      .trim(),
  ];
};

const updateProjectValidator = () => {
  return [
    body("name")
      .optional()
      .isString()
      .withMessage("Project name must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Project name cannot be empty"),
    body("description")
      .optional()
      .isString()
      .withMessage("Project description must be a string")
      .bail()
      .trim(),
  ];
};

const addMemberToProjectValidator = () => {
  return [
    body("email")
      .isString()
      .withMessage("Email must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Email is required")
      .isEmail()
      .withMessage("Email is invalid"),
    body("role")
      .isString()
      .withMessage("Role must be a string")
      .bail()
      .notEmpty()
      .withMessage("Role is required")
      .isIn(AvailableUserRoles)
      .withMessage(
        `Role must be one of: ${AvailableUserRoles.join(", ")}`
      ),
  ];
};

const updateMemberRoleValidator = () => {
  return [
    body("newRole")
      .isString()
      .withMessage("New role must be a string")
      .bail()
      .notEmpty()
      .withMessage("New role is required")
      .isIn(AvailableUserRoles)
      .withMessage(
        `Role must be one of: ${AvailableUserRoles.join(", ")}`
      ),
  ];
};

const createTaskValidator = () => {
  return [
    body("title")
      .isString()
      .withMessage("Task title must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Task title is required"),
    body("description")
      .optional()
      .isString()
      .withMessage("Task description must be a string")
      .bail()
      .trim(),
    body("assignedTo")
      .optional({ values: "falsy" })
      .isString()
      .withMessage("assignedTo must be a string")
      .bail()
      .isMongoId()
      .withMessage("assignedTo must be a valid user ID"),
    body("status")
      .optional()
      .isString()
      .withMessage("Status must be a string")
      .bail()
      .isIn(AvailableTaskStatuses)
      .withMessage(
        `Status must be one of: ${AvailableTaskStatuses.join(", ")}`
      ),
  ];
};

const updateTaskValidator = () => {
  return [
    body("title")
      .optional()
      .isString()
      .withMessage("Task title must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Task title cannot be empty"),
    body("description")
      .optional()
      .isString()
      .withMessage("Task description must be a string")
      .bail()
      .trim(),
    body("assignedTo")
      .optional({ values: "falsy" })
      .isString()
      .withMessage("assignedTo must be a string")
      .bail()
      .isMongoId()
      .withMessage("assignedTo must be a valid user ID"),
    body("status")
      .optional()
      .isString()
      .withMessage("Status must be a string")
      .bail()
      .isIn(AvailableTaskStatuses)
      .withMessage(
        `Status must be one of: ${AvailableTaskStatuses.join(", ")}`
      ),
  ];
};

const createSubTaskValidator = () => {
  return [
    body("title")
      .isString()
      .withMessage("Subtask title must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Subtask title is required"),
  ];
};

const updateSubTaskValidator = () => {
  return [
    body("title")
      .optional()
      .isString()
      .withMessage("Subtask title must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Subtask title cannot be empty"),
    body("isCompleted")
      .optional()
      .isBoolean()
      .withMessage("isCompleted must be a boolean"),
  ];
};

const createNoteValidator = () => {
  return [
    body("content")
      .isString()
      .withMessage("Note content must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Note content is required"),
  ];
};

const updateNoteValidator = () => {
  return [
    body("content")
      .isString()
      .withMessage("Note content must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Note content is required"),
  ];
};

export {
  userRegisterValidator,
  userLoginValidator,
  userChangeCurrentPasswordValidator,
  userForgotPasswordValidator,
  userResetForgotPasswordValidator,
  createProjectValidator,
  updateProjectValidator,
  addMemberToProjectValidator,
  updateMemberRoleValidator,
  createTaskValidator,
  updateTaskValidator,
  createSubTaskValidator,
  updateSubTaskValidator,
  createNoteValidator,
  updateNoteValidator,
};
