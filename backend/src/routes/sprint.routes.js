import { Router } from "express";
import {
  getSprints,
  createSprint,
  updateSprint,
  deleteSprint,
  startSprint,
  completeSprint,
  getSprintMetrics,
} from "../controllers/sprint.controllers.js";
import {
  verifyJWT,
  validateProjectPermission,
} from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validator.middleware.js";
import {
  createSprintValidator,
  updateSprintValidator,
  startSprintValidator,
  completeSprintValidator,
} from "../validators/index.js";
import { AvailableUserRoles, UserRolesEnum } from "../utils/constants.js";

const router = Router();

router.use(verifyJWT);

router
  .route("/:projectId")
  .get(validateProjectPermission(AvailableUserRoles), getSprints)
  .post(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    createSprintValidator(),
    validate,
    createSprint
  );

router
  .route("/:projectId/:sprintId")
  .put(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    updateSprintValidator(),
    validate,
    updateSprint
  )
  .delete(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    deleteSprint
  );

router
  .route("/:projectId/:sprintId/start")
  .post(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    startSprintValidator(),
    validate,
    startSprint
  );

router
  .route("/:projectId/:sprintId/complete")
  .post(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    completeSprintValidator(),
    validate,
    completeSprint
  );

router
  .route("/:projectId/:sprintId/metrics")
  .get(validateProjectPermission(AvailableUserRoles), getSprintMetrics);

export default router;
