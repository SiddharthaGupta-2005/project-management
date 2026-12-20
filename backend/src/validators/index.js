import { body, query } from "express-validator";
import {
  AvailableComponentDefaultAssignees,
  AvailableIssueLinkTypes,
  AvailableIssuePriorities,
  AvailableIssueTypes,
  AvailableProjectTypes,
  AvailableStatusCategories,
  AvailableUserRoles,
  AvailableVersionStatuses,
} from "../utils/constants.js";

const isWithinBcryptByteLimit = (value) =>
  Buffer.byteLength(value, "utf8") <= 72;

const userRegisterValidator = () => {
  return [
    body("email")
      .isString()
      .withMessage("Email must be a string")
      .trim()
      .notEmpty()
      .withMessage("Email is required")
      .isLength({ max: 254 })
      .withMessage("Email must be at most 254 characters")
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
      .withMessage("Username must be at least 3 characters long")
      .isLength({ max: 32 })
      .withMessage("Username must be at most 32 characters long")
      .matches(/^[a-z0-9_-]+$/)
      .withMessage(
        "Username may only contain lowercase letters, numbers, underscores, and hyphens"
      ),
    body("password")
      .isString()
      .withMessage("Password must be a string")
      .notEmpty()
      .withMessage("Password is required")
      .isLength({ min: 6 })
      .withMessage("Password must be at least 6 characters long")
      .isLength({ max: 128 })
      .withMessage("Password must be at most 128 characters long")
      .custom(isWithinBcryptByteLimit)
      .withMessage("Password must be at most 72 UTF-8 bytes"),
    body("fullName")
      .optional()
      .isString()
      .withMessage("Full name must be a string")
      .trim()
      .isLength({ max: 120 })
      .withMessage("Full name must be at most 120 characters"),
  ];
};

const userLoginValidator = () => {
  return [
    body("email")
      .optional()
      .isString()
      .withMessage("Email must be a string")
      .trim()
      .isLength({ max: 254 })
      .withMessage("Email must be at most 254 characters")
      .isEmail()
      .withMessage("Email is invalid"),
    body("username")
      .optional()
      .isString()
      .withMessage("Username must be a string")
      .trim()
      .isLength({ max: 64 })
      .withMessage("Username must be at most 64 characters"),
    body("password")
      .isString()
      .withMessage("Password must be a string")
      .notEmpty()
      .withMessage("Password is required")
      .isLength({ max: 128 })
      .withMessage("Password must be at most 128 characters"),
  ];
};

const userChangeCurrentPasswordValidator = () => {
  return [
    body("oldPassword")
      .isString()
      .withMessage("Old password must be a string")
      .notEmpty()
      .withMessage("Old password is required")
      .isLength({ max: 128 })
      .withMessage("Old password must be at most 128 characters"),
    body("newPassword")
      .isString()
      .withMessage("New password must be a string")
      .notEmpty()
      .withMessage("New password is required")
      .isLength({ min: 6 })
      .withMessage("New password must be at least 6 characters long")
      .isLength({ max: 128 })
      .withMessage("New password must be at most 128 characters long")
      .custom(isWithinBcryptByteLimit)
      .withMessage("New password must be at most 72 UTF-8 bytes"),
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
      .isLength({ max: 254 })
      .withMessage("Email must be at most 254 characters")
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
      .withMessage("New password must be at least 6 characters long")
      .isLength({ max: 128 })
      .withMessage("New password must be at most 128 characters long")
      .custom(isWithinBcryptByteLimit)
      .withMessage("New password must be at most 72 UTF-8 bytes"),
  ];
};

const resendEmailVerificationValidator = () => {
  return [
    body("email")
      .optional()
      .isString()
      .withMessage("Email must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Email cannot be empty")
      .isLength({ max: 254 })
      .withMessage("Email must be at most 254 characters")
      .isEmail()
      .withMessage("Email is invalid"),
  ];
};

const paginationQueryValidator = () => {
  return [
    query("page")
      .optional()
      .isInt({ min: 1, max: 10000 })
      .withMessage("page must be an integer between 1 and 10000"),
    query("limit")
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage("limit must be an integer between 1 and 100"),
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
      .withMessage("Project name is required")
      .isLength({ max: 120 })
      .withMessage("Project name must be at most 120 characters"),
    body("description")
      .optional()
      .isString()
      .withMessage("Project description must be a string")
      .bail()
      .trim()
      .isLength({ max: 2000 })
      .withMessage("Project description must be at most 2000 characters"),
    body("key")
      .optional()
      .isString()
      .withMessage("Project key must be a string")
      .bail()
      .trim()
      .toUpperCase()
      .matches(/^[A-Z][A-Z0-9]{1,9}$/)
      .withMessage(
        "Project key must be 2-10 uppercase alphanumeric characters starting with a letter"
      ),
    body("projectType")
      .optional()
      .isString()
      .withMessage("Project type must be a string")
      .bail()
      .isIn(AvailableProjectTypes)
      .withMessage(
        `Project type must be one of: ${AvailableProjectTypes.join(", ")}`
      ),
    body("labels")
      .optional()
      .isArray({ max: 100 })
      .withMessage("Labels must be an array of at most 100 items"),
    body("labels.*")
      .optional()
      .isString()
      .withMessage("Each label must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Labels cannot be empty")
      .isLength({ max: 40 })
      .withMessage("Each label must be at most 40 characters"),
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
      .withMessage("Project name cannot be empty")
      .isLength({ max: 120 })
      .withMessage("Project name must be at most 120 characters"),
    body("description")
      .optional()
      .isString()
      .withMessage("Project description must be a string")
      .bail()
      .trim()
      .isLength({ max: 2000 })
      .withMessage("Project description must be at most 2000 characters"),
    body("projectType")
      .optional()
      .isString()
      .withMessage("Project type must be a string")
      .bail()
      .isIn(AvailableProjectTypes)
      .withMessage(
        `Project type must be one of: ${AvailableProjectTypes.join(", ")}`
      ),
    body("labels")
      .optional()
      .isArray({ max: 100 })
      .withMessage("Labels must be an array of at most 100 items"),
    body("labels.*")
      .optional()
      .isString()
      .withMessage("Each label must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Labels cannot be empty")
      .isLength({ max: 40 })
      .withMessage("Each label must be at most 40 characters"),
  ];
};

const updateWorkflowValidator = () => {
  return [
    body("workflowColumns")
      .isArray({ min: 1, max: 12 })
      .withMessage("workflowColumns must be an array of 1 to 12 columns"),
    body("workflowColumns.*.id")
      .isString()
      .withMessage("Column id must be a string")
      .bail()
      .trim()
      .matches(/^[a-z0-9_]{1,40}$/)
      .withMessage(
        "Column id must be 1-40 lowercase letters, numbers, or underscores"
      ),
    body("workflowColumns.*.name")
      .isString()
      .withMessage("Column name must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Column name is required")
      .isLength({ max: 60 })
      .withMessage("Column name must be at most 60 characters"),
    body("workflowColumns.*.category")
      .isString()
      .withMessage("Column category must be a string")
      .bail()
      .isIn(AvailableStatusCategories)
      .withMessage(
        `Column category must be one of: ${AvailableStatusCategories.join(", ")}`
      ),
    body("workflowColumns.*.wipLimit")
      .optional({ values: "null" })
      .isInt({ min: 1, max: 1000 })
      .withMessage("wipLimit must be an integer between 1 and 1000"),
    body("fallbackStatus")
      .optional()
      .isString()
      .withMessage("fallbackStatus must be a string")
      .bail()
      .trim()
      .matches(/^[a-z0-9_]{1,40}$/)
      .withMessage("fallbackStatus must be a valid column id"),
  ];
};

const updateProjectLabelsValidator = () => {
  return [
    body("labels")
      .isArray({ max: 100 })
      .withMessage("Labels must be an array of at most 100 items"),
    body("labels.*")
      .isString()
      .withMessage("Each label must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Labels cannot be empty")
      .isLength({ max: 40 })
      .withMessage("Each label must be at most 40 characters"),
    body("removeFromIssues")
      .optional()
      .isBoolean({ strict: true })
      .withMessage("removeFromIssues must be a boolean"),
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
      .isLength({ max: 254 })
      .withMessage("Email must be at most 254 characters")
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

const issueFieldsValidators = () => [
  body("issueType")
    .optional()
    .isString()
    .withMessage("issueType must be a string")
    .bail()
    .isIn(AvailableIssueTypes)
    .withMessage(
      `issueType must be one of: ${AvailableIssueTypes.join(", ")}`
    ),
  body("priority")
    .optional()
    .isString()
    .withMessage("priority must be a string")
    .bail()
    .isIn(AvailableIssuePriorities)
    .withMessage(
      `priority must be one of: ${AvailableIssuePriorities.join(", ")}`
    ),
  body("epic")
    .optional({ values: "null" })
    .isString()
    .withMessage("epic must be a string")
    .bail()
    .trim()
    .custom((value) => {
      if (value === "") return true;
      if (!/^[a-fA-F0-9]{24}$/.test(value)) {
        throw new Error("epic must be a valid issue ID");
      }
      return true;
    }),
  body("storyPoints")
    .optional({ values: "null" })
    .custom((value) => {
      if (value === "") return true;
      const num = typeof value === "number" ? value : Number(String(value).trim());
      if (
        typeof value === "boolean" ||
        String(value).trim() === "" ||
        !Number.isFinite(num) ||
        num < 0 ||
        num > 1000
      ) {
        throw new Error("storyPoints must be a number between 0 and 1000");
      }
      return true;
    }),
  body("originalEstimateMinutes")
    .optional({ values: "null" })
    .custom((value) => {
      if (value === "") return true;
      const str = String(value).trim();
      if (
        typeof value === "boolean" ||
        !/^\d+$/.test(str) ||
        Number(str) > 1000000
      ) {
        throw new Error(
          "originalEstimateMinutes must be a non-negative integer"
        );
      }
      return true;
    }),
  body("remainingEstimateMinutes")
    .optional({ values: "null" })
    .custom((value) => {
      if (value === "") return true;
      const str = String(value).trim();
      if (
        typeof value === "boolean" ||
        !/^\d+$/.test(str) ||
        Number(str) > 1000000
      ) {
        throw new Error(
          "remainingEstimateMinutes must be a non-negative integer"
        );
      }
      return true;
    }),
  body("labels")
    .optional()
    .customSanitizer((value) => {
      if (typeof value === "string") {
        try {
          const parsed = JSON.parse(value);
          if (Array.isArray(parsed)) return parsed;
        } catch {
          return value;
        }
      }
      return value;
    })
    .isArray({ max: 20 })
    .withMessage("labels must be an array of at most 20 items"),
  body("labels.*")
    .optional()
    .isString()
    .withMessage("Each label must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Labels cannot be empty")
    .isLength({ max: 40 })
    .withMessage("Each label must be at most 40 characters"),
  body("startDate")
    .optional({ values: "null" })
    .custom((value) => {
      if (value === "") return true;
      if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}/.test(value) ||
        Number.isNaN(Date.parse(value))
      ) {
        throw new Error("startDate must be a valid ISO 8601 date");
      }
      return true;
    }),
  body("dueDate")
    .optional({ values: "null" })
    .custom((value) => {
      if (value === "") return true;
      if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}/.test(value) ||
        Number.isNaN(Date.parse(value))
      ) {
        throw new Error("dueDate must be a valid ISO 8601 date");
      }
      return true;
    }),
  body("environment")
    .optional({ values: "null" })
    .isString()
    .withMessage("environment must be a string")
    .bail()
    .trim()
    .isLength({ max: 2000 })
    .withMessage("environment must be at most 2000 characters"),
  body("sprint")
    .optional({ values: "null" })
    .isString()
    .withMessage("sprint must be a string")
    .bail()
    .trim()
    .custom((value) => {
      if (value === "") return true;
      if (!/^[a-fA-F0-9]{24}$/.test(value)) {
        throw new Error("sprint must be a valid sprint ID");
      }
      return true;
    }),
  body("components")
    .optional()
    .isArray({ max: 20 })
    .withMessage("components must be an array of at most 20 items"),
  body("components.*")
    .optional()
    .isString()
    .matches(/^[a-fA-F0-9]{24}$/)
    .withMessage("Each component must be a valid component ID"),
  body("fixVersions")
    .optional()
    .isArray({ max: 20 })
    .withMessage("fixVersions must be an array of at most 20 items"),
  body("fixVersions.*")
    .optional()
    .isString()
    .matches(/^[a-fA-F0-9]{24}$/)
    .withMessage("Each fixVersion must be a valid version ID"),
  body("affectedVersions")
    .optional()
    .isArray({ max: 20 })
    .withMessage("affectedVersions must be an array of at most 20 items"),
  body("affectedVersions.*")
    .optional()
    .isString()
    .matches(/^[a-fA-F0-9]{24}$/)
    .withMessage("Each affectedVersion must be a valid version ID"),
];

const createTaskValidator = () => {
  return [
    body("title")
      .isString()
      .withMessage("Task title must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Task title is required")
      .isLength({ max: 200 })
      .withMessage("Task title must be at most 200 characters"),
    body("description")
      .optional()
      .isString()
      .withMessage("Task description must be a string")
      .bail()
      .trim()
      .isLength({ max: 5000 })
      .withMessage("Task description must be at most 5000 characters"),
    body("assignedTo")
      .optional({ values: "null" })
      .isString()
      .withMessage("assignedTo must be a string")
      .bail()
      .trim()
      .custom((value) => {
        if (value === "") return true;
        if (!/^[a-fA-F0-9]{24}$/.test(value)) {
          throw new Error("assignedTo must be a valid user ID");
        }
        return true;
      }),
    body("status")
      .optional()
      .isString()
      .withMessage("Status must be a string")
      .bail()
      .trim()
      .matches(/^[a-z0-9_]{1,40}$/)
      .withMessage("Status must be a valid workflow column id"),
    ...issueFieldsValidators(),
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
      .withMessage("Task title cannot be empty")
      .isLength({ max: 200 })
      .withMessage("Task title must be at most 200 characters"),
    body("description")
      .optional()
      .isString()
      .withMessage("Task description must be a string")
      .bail()
      .trim()
      .isLength({ max: 5000 })
      .withMessage("Task description must be at most 5000 characters"),
    body("assignedTo")
      .optional({ values: "null" })
      .isString()
      .withMessage("assignedTo must be a string")
      .bail()
      .trim()
      .custom((value) => {
        if (value === "") return true;
        if (!/^[a-fA-F0-9]{24}$/.test(value)) {
          throw new Error("assignedTo must be a valid user ID");
        }
        return true;
      }),
    body("status")
      .optional()
      .isString()
      .withMessage("Status must be a string")
      .bail()
      .trim()
      .matches(/^[a-z0-9_]{1,40}$/)
      .withMessage("Status must be a valid workflow column id"),
    body("rank")
      .optional()
      .isFloat()
      .withMessage("rank must be a number"),
    ...issueFieldsValidators(),
  ];
};

const reorderTaskValidator = () => {
  return [
    body("status")
      .optional()
      .isString()
      .withMessage("Status must be a string")
      .bail()
      .trim()
      .matches(/^[a-z0-9_]{1,40}$/)
      .withMessage("Status must be a valid workflow column id"),
    body("beforeTaskId")
      .optional({ values: "null" })
      .isString()
      .withMessage("beforeTaskId must be a string")
      .bail()
      .trim()
      .custom((value) => {
        if (value === "") return true;
        if (!/^[a-fA-F0-9]{24}$/.test(value)) {
          throw new Error("beforeTaskId must be a valid task ID");
        }
        return true;
      }),
    body("afterTaskId")
      .optional({ values: "null" })
      .isString()
      .withMessage("afterTaskId must be a string")
      .bail()
      .trim()
      .custom((value) => {
        if (value === "") return true;
        if (!/^[a-fA-F0-9]{24}$/.test(value)) {
          throw new Error("afterTaskId must be a valid task ID");
        }
        return true;
      }),
  ];
};

const createCommentValidator = () => {
  return [
    body("body")
      .isString()
      .withMessage("Comment body must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Comment body is required")
      .isLength({ max: 10000 })
      .withMessage("Comment body must be at most 10000 characters"),
  ];
};

const updateCommentValidator = () => {
  return [
    body("body")
      .isString()
      .withMessage("Comment body must be a string")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Comment body is required")
      .isLength({ max: 10000 })
      .withMessage("Comment body must be at most 10000 characters"),
  ];
};

const createIssueLinkValidator = () => {
  return [
    body("targetTaskId")
      .isString()
      .withMessage("targetTaskId must be a string")
      .bail()
      .trim()
      .matches(/^[a-fA-F0-9]{24}$/)
      .withMessage("targetTaskId must be a valid task ID"),
    body("linkType")
      .isString()
      .withMessage("linkType must be a string")
      .bail()
      .isIn(AvailableIssueLinkTypes)
      .withMessage(
        `linkType must be one of: ${AvailableIssueLinkTypes.join(", ")}`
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
      .withMessage("Subtask title is required")
      .isLength({ max: 200 })
      .withMessage("Subtask title must be at most 200 characters"),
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
      .withMessage("Subtask title cannot be empty")
      .isLength({ max: 200 })
      .withMessage("Subtask title must be at most 200 characters"),
    body("isCompleted")
      .optional()
      .isBoolean({ strict: true })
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
      .withMessage("Note content is required")
      .isLength({ max: 10000 })
      .withMessage("Note content must be at most 10000 characters"),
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
      .withMessage("Note content is required")
      .isLength({ max: 10000 })
      .withMessage("Note content must be at most 10000 characters"),
  ];
};

const createSprintValidator = () => [
  body("name")
    .isString()
    .withMessage("Sprint name must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Sprint name is required")
    .isLength({ max: 100 })
    .withMessage("Sprint name must be at most 100 characters"),
  body("goal")
    .optional()
    .isString()
    .withMessage("Sprint goal must be a string")
    .bail()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Sprint goal must be at most 1000 characters"),
  body("startDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("startDate must be a valid ISO 8601 date"),
  body("endDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("endDate must be a valid ISO 8601 date"),
];

const updateSprintValidator = () => [
  body("name")
    .optional()
    .isString()
    .withMessage("Sprint name must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Sprint name cannot be empty")
    .isLength({ max: 100 })
    .withMessage("Sprint name must be at most 100 characters"),
  body("goal")
    .optional()
    .isString()
    .withMessage("Sprint goal must be a string")
    .bail()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Sprint goal must be at most 1000 characters"),
  body("startDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("startDate must be a valid ISO 8601 date"),
  body("endDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("endDate must be a valid ISO 8601 date"),
];

const startSprintValidator = () => [
  body("goal")
    .optional()
    .isString()
    .withMessage("Sprint goal must be a string")
    .bail()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("Sprint goal must be at most 1000 characters"),
  body("startDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("startDate must be a valid ISO 8601 date"),
  body("endDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("endDate must be a valid ISO 8601 date"),
];

const completeSprintValidator = () => [
  body("moveIncompleteToSprintId")
    .optional({ values: "null" })
    .isString()
    .withMessage("moveIncompleteToSprintId must be a string")
    .bail()
    .trim()
    .custom((value) => {
      if (value === "") return true;
      if (!/^[a-fA-F0-9]{24}$/.test(value)) {
        throw new Error("moveIncompleteToSprintId must be a valid sprint ID");
      }
      return true;
    }),
];

const createWorklogValidator = () => [
  body("timeSpentMinutes")
    .isInt({ min: 1, max: 100000 })
    .withMessage("timeSpentMinutes must be an integer between 1 and 100000"),
  body("startedAt")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("startedAt must be a valid ISO 8601 date"),
  body("description")
    .optional()
    .isString()
    .withMessage("Worklog description must be a string")
    .bail()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Worklog description must be at most 500 characters"),
  body("remainingEstimateMinutes")
    .optional({ values: "null" })
    .isInt({ min: 0, max: 1000000 })
    .withMessage("remainingEstimateMinutes must be a non-negative integer"),
];

const bulkTasksValidator = () => [
  body("taskIds")
    .isArray({ min: 1, max: 100 })
    .withMessage("taskIds must be an array of 1 to 100 task IDs"),
  body("taskIds.*")
    .isString()
    .matches(/^[a-fA-F0-9]{24}$/)
    .withMessage("Each taskId must be a valid task ID"),
  body("action")
    .isString()
    .isIn(["update", "delete"])
    .withMessage("action must be 'update' or 'delete'"),
  body("updates")
    .optional()
    .isObject()
    .withMessage("updates must be an object"),
];

const createComponentValidator = () => [
  body("name")
    .isString()
    .withMessage("Component name must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Component name is required")
    .isLength({ max: 80 })
    .withMessage("Component name must be at most 80 characters"),
  body("description")
    .optional()
    .isString()
    .withMessage("Description must be a string")
    .bail()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Description must be at most 500 characters"),
  body("lead")
    .optional({ values: "null" })
    .isString()
    .trim()
    .custom((value) => {
      if (value === "") return true;
      if (!/^[a-fA-F0-9]{24}$/.test(value)) {
        throw new Error("lead must be a valid user ID");
      }
      return true;
    }),
  body("defaultAssigneeType")
    .optional()
    .isString()
    .isIn(AvailableComponentDefaultAssignees)
    .withMessage(
      `defaultAssigneeType must be one of: ${AvailableComponentDefaultAssignees.join(", ")}`
    ),
];

const updateComponentValidator = () => [
  body("name")
    .optional()
    .isString()
    .withMessage("Component name must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Component name cannot be empty")
    .isLength({ max: 80 })
    .withMessage("Component name must be at most 80 characters"),
  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Description must be at most 500 characters"),
  body("lead")
    .optional({ values: "null" })
    .isString()
    .trim()
    .custom((value) => {
      if (value === "") return true;
      if (!/^[a-fA-F0-9]{24}$/.test(value)) {
        throw new Error("lead must be a valid user ID");
      }
      return true;
    }),
  body("defaultAssigneeType")
    .optional()
    .isString()
    .isIn(AvailableComponentDefaultAssignees)
    .withMessage(
      `defaultAssigneeType must be one of: ${AvailableComponentDefaultAssignees.join(", ")}`
    ),
];

const createVersionValidator = () => [
  body("name")
    .isString()
    .withMessage("Version name must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Version name is required")
    .isLength({ max: 80 })
    .withMessage("Version name must be at most 80 characters"),
  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Description must be at most 500 characters"),
  body("status")
    .optional()
    .isString()
    .isIn(AvailableVersionStatuses)
    .withMessage(
      `status must be one of: ${AvailableVersionStatuses.join(", ")}`
    ),
  body("startDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("startDate must be a valid ISO 8601 date"),
  body("releaseDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("releaseDate must be a valid ISO 8601 date"),
];

const updateVersionValidator = () => [
  body("name")
    .optional()
    .isString()
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Version name cannot be empty")
    .isLength({ max: 80 })
    .withMessage("Version name must be at most 80 characters"),
  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Description must be at most 500 characters"),
  body("status")
    .optional()
    .isString()
    .isIn(AvailableVersionStatuses)
    .withMessage(
      `status must be one of: ${AvailableVersionStatuses.join(", ")}`
    ),
  body("startDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("startDate must be a valid ISO 8601 date"),
  body("releaseDate")
    .optional({ values: "null" })
    .isISO8601()
    .withMessage("releaseDate must be a valid ISO 8601 date"),
];

const releaseVersionValidator = () => [
  body("moveToVersionId")
    .optional({ values: "null" })
    .isString()
    .trim()
    .custom((value) => {
      if (value === "") return true;
      if (!/^[a-fA-F0-9]{24}$/.test(value)) {
        throw new Error("moveToVersionId must be a valid version ID");
      }
      return true;
    }),
];

const createFilterValidator = () => [
  body("name")
    .isString()
    .withMessage("Filter name must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Filter name is required")
    .isLength({ max: 100 })
    .withMessage("Filter name must be at most 100 characters"),
  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Description must be at most 500 characters"),
  body("jql")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 2000 })
    .withMessage("JQL must be at most 2000 characters"),
  body("isSharedWithProject")
    .optional()
    .isBoolean({ strict: true })
    .withMessage("isSharedWithProject must be a boolean"),
];

const updateFilterValidator = () => [
  body("name")
    .optional()
    .isString()
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Filter name cannot be empty")
    .isLength({ max: 100 })
    .withMessage("Filter name must be at most 100 characters"),
  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Description must be at most 500 characters"),
  body("jql")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 2000 })
    .withMessage("JQL must be at most 2000 characters"),
  body("isSharedWithProject")
    .optional()
    .isBoolean({ strict: true })
    .withMessage("isSharedWithProject must be a boolean"),
  body("toggleStar")
    .optional()
    .isBoolean({ strict: true })
    .withMessage("toggleStar must be a boolean"),
];

export {
  userRegisterValidator,
  userLoginValidator,
  userChangeCurrentPasswordValidator,
  userForgotPasswordValidator,
  userResetForgotPasswordValidator,
  resendEmailVerificationValidator,
  paginationQueryValidator,
  createProjectValidator,
  updateProjectValidator,
  updateWorkflowValidator,
  updateProjectLabelsValidator,
  addMemberToProjectValidator,
  updateMemberRoleValidator,
  createTaskValidator,
  updateTaskValidator,
  reorderTaskValidator,
  createCommentValidator,
  updateCommentValidator,
  createIssueLinkValidator,
  createSubTaskValidator,
  updateSubTaskValidator,
  createNoteValidator,
  updateNoteValidator,
  createSprintValidator,
  updateSprintValidator,
  startSprintValidator,
  completeSprintValidator,
  createWorklogValidator,
  bulkTasksValidator,
  createComponentValidator,
  updateComponentValidator,
  createVersionValidator,
  updateVersionValidator,
  releaseVersionValidator,
  createFilterValidator,
  updateFilterValidator,
};
