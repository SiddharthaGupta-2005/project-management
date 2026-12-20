import { Router } from "express";
import {
  getTasks,
  createTask,
  getTaskById,
  updateTask,
  reorderTask,
  deleteTask,
  deleteTaskAttachment,
  watchTask,
  unwatchTask,
  getTaskComments,
  createTaskComment,
  updateTaskComment,
  deleteTaskComment,
  getTaskActivity,
  createIssueLink,
  deleteIssueLink,
  getTaskWorklogs,
  createTaskWorklog,
  deleteTaskWorklog,
  bulkTasks,
  getTaskAttachment,
  createSubTask,
  updateSubTask,
  deleteSubTask,
} from "../controllers/task.controllers.js";
import {
  verifyJWT,
  validateProjectPermission,
} from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validator.middleware.js";
import { sanitizeRequest } from "../middlewares/sanitize.middleware.js";
import {
  upload,
  validateUploadedFiles,
} from "../middlewares/multer.middleware.js";
import {
  createTaskValidator,
  updateTaskValidator,
  reorderTaskValidator,
  createCommentValidator,
  updateCommentValidator,
  createIssueLinkValidator,
  createWorklogValidator,
  bulkTasksValidator,
  createSubTaskValidator,
  updateSubTaskValidator,
  paginationQueryValidator,
} from "../validators/index.js";
import { AvailableUserRoles, UserRolesEnum } from "../utils/constants.js";

const router = Router();

router.use(verifyJWT);

router
  .route("/:projectId")
  .get(
    validateProjectPermission(AvailableUserRoles),
    paginationQueryValidator(),
    validate,
    getTasks
  )
  .post(
    validateProjectPermission(AvailableUserRoles),
    upload.array("attachments", 5),
    validateUploadedFiles,
    sanitizeRequest,
    createTaskValidator(),
    validate,
    createTask
  );

router
  .route("/:projectId/bulk")
  .post(
    validateProjectPermission(AvailableUserRoles),
    bulkTasksValidator(),
    validate,
    bulkTasks
  );

router.route("/:projectId/attachments/:filename").get(getTaskAttachment);

router
  .route("/:projectId/t/:taskId")
  .get(validateProjectPermission(AvailableUserRoles), getTaskById)
  .put(
    validateProjectPermission(AvailableUserRoles),
    upload.array("attachments", 5),
    validateUploadedFiles,
    sanitizeRequest,
    updateTaskValidator(),
    validate,
    updateTask
  )
  .delete(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    deleteTask
  );

router
  .route("/:projectId/t/:taskId/reorder")
  .put(
    validateProjectPermission(AvailableUserRoles),
    reorderTaskValidator(),
    validate,
    reorderTask
  );

router
  .route("/:projectId/t/:taskId/attachments/:filename")
  .delete(
    validateProjectPermission(AvailableUserRoles),
    deleteTaskAttachment
  );

router
  .route("/:projectId/t/:taskId/watch")
  .post(validateProjectPermission(AvailableUserRoles), watchTask)
  .delete(validateProjectPermission(AvailableUserRoles), unwatchTask);

router
  .route("/:projectId/t/:taskId/comments")
  .get(
    validateProjectPermission(AvailableUserRoles),
    paginationQueryValidator(),
    validate,
    getTaskComments
  )
  .post(
    validateProjectPermission(AvailableUserRoles),
    createCommentValidator(),
    validate,
    createTaskComment
  );

router
  .route("/:projectId/t/:taskId/comments/:commentId")
  .put(
    validateProjectPermission(AvailableUserRoles),
    updateCommentValidator(),
    validate,
    updateTaskComment
  )
  .delete(validateProjectPermission(AvailableUserRoles), deleteTaskComment);

router
  .route("/:projectId/t/:taskId/activity")
  .get(
    validateProjectPermission(AvailableUserRoles),
    paginationQueryValidator(),
    validate,
    getTaskActivity
  );

router
  .route("/:projectId/t/:taskId/links")
  .post(
    validateProjectPermission(AvailableUserRoles),
    createIssueLinkValidator(),
    validate,
    createIssueLink
  );

router
  .route("/:projectId/t/:taskId/links/:linkId")
  .delete(validateProjectPermission(AvailableUserRoles), deleteIssueLink);

router
  .route("/:projectId/t/:taskId/worklogs")
  .get(validateProjectPermission(AvailableUserRoles), getTaskWorklogs)
  .post(
    validateProjectPermission(AvailableUserRoles),
    createWorklogValidator(),
    validate,
    createTaskWorklog
  );

router
  .route("/:projectId/t/:taskId/worklogs/:worklogId")
  .delete(validateProjectPermission(AvailableUserRoles), deleteTaskWorklog);

router
  .route("/:projectId/t/:taskId/subtasks")
  .post(
    validateProjectPermission(AvailableUserRoles),
    createSubTaskValidator(),
    validate,
    createSubTask
  );

router
  .route("/:projectId/st/:subTaskId")
  .put(
    validateProjectPermission(AvailableUserRoles),
    updateSubTaskValidator(),
    validate,
    updateSubTask
  )
  .delete(
    validateProjectPermission(AvailableUserRoles),
    deleteSubTask
  );

export default router;
