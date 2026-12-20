import { Router } from "express";
import {
  getProjects,
  getProjectById,
  createProject,
  updateProject,
  deleteProject,
  updateProjectWorkflow,
  updateProjectLabels,
  getProjectSummary,
  getProjectActivity,
  getComponents,
  createComponent,
  updateComponent,
  deleteComponent,
  getVersions,
  createVersion,
  updateVersion,
  releaseVersion,
  deleteVersion,
  addMemberToProject,
  getProjectMembers,
  updateMemberRole,
  deleteMember,
} from "../controllers/project.controllers.js";
import {
  getBurndownReport,
  getVelocityReport,
  getCumulativeReport,
} from "../controllers/report.controllers.js";
import {
  verifyJWT,
  validateProjectPermission,
} from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validator.middleware.js";
import {
  createProjectValidator,
  updateProjectValidator,
  updateWorkflowValidator,
  updateProjectLabelsValidator,
  createComponentValidator,
  updateComponentValidator,
  createVersionValidator,
  updateVersionValidator,
  releaseVersionValidator,
  addMemberToProjectValidator,
  updateMemberRoleValidator,
  paginationQueryValidator,
} from "../validators/index.js";
import { AvailableUserRoles, UserRolesEnum } from "../utils/constants.js";

const router = Router();

router.use(verifyJWT);

router
  .route("/")
  .get(paginationQueryValidator(), validate, getProjects)
  .post(createProjectValidator(), validate, createProject);

router
  .route("/:projectId")
  .get(validateProjectPermission(AvailableUserRoles), getProjectById)
  .put(
    validateProjectPermission([UserRolesEnum.ADMIN]),
    updateProjectValidator(),
    validate,
    updateProject
  )
  .delete(validateProjectPermission([UserRolesEnum.ADMIN]), deleteProject);

router
  .route("/:projectId/workflow")
  .put(
    validateProjectPermission([UserRolesEnum.ADMIN]),
    updateWorkflowValidator(),
    validate,
    updateProjectWorkflow
  );

router
  .route("/:projectId/labels")
  .put(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    updateProjectLabelsValidator(),
    validate,
    updateProjectLabels
  );

router
  .route("/:projectId/summary")
  .get(validateProjectPermission(AvailableUserRoles), getProjectSummary);

router
  .route("/:projectId/activity")
  .get(
    validateProjectPermission(AvailableUserRoles),
    paginationQueryValidator(),
    validate,
    getProjectActivity
  );

router
  .route("/:projectId/components")
  .get(validateProjectPermission(AvailableUserRoles), getComponents)
  .post(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    createComponentValidator(),
    validate,
    createComponent
  );

router
  .route("/:projectId/components/:componentId")
  .put(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    updateComponentValidator(),
    validate,
    updateComponent
  )
  .delete(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    deleteComponent
  );

router
  .route("/:projectId/versions")
  .get(validateProjectPermission(AvailableUserRoles), getVersions)
  .post(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    createVersionValidator(),
    validate,
    createVersion
  );

router
  .route("/:projectId/versions/:versionId")
  .put(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    updateVersionValidator(),
    validate,
    updateVersion
  )
  .delete(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    deleteVersion
  );

router
  .route("/:projectId/versions/:versionId/release")
  .post(
    validateProjectPermission([
      UserRolesEnum.ADMIN,
      UserRolesEnum.PROJECT_ADMIN,
    ]),
    releaseVersionValidator(),
    validate,
    releaseVersion
  );

router
  .route("/:projectId/reports/burndown")
  .get(validateProjectPermission(AvailableUserRoles), getBurndownReport);

router
  .route("/:projectId/reports/velocity")
  .get(validateProjectPermission(AvailableUserRoles), getVelocityReport);

router
  .route("/:projectId/reports/cumulative")
  .get(validateProjectPermission(AvailableUserRoles), getCumulativeReport);

router
  .route("/:projectId/members")
  .get(
    validateProjectPermission(AvailableUserRoles),
    paginationQueryValidator(),
    validate,
    getProjectMembers
  )
  .post(
    validateProjectPermission([UserRolesEnum.ADMIN]),
    addMemberToProjectValidator(),
    validate,
    addMemberToProject
  );

router
  .route("/:projectId/members/:userId")
  .put(
    validateProjectPermission([UserRolesEnum.ADMIN]),
    updateMemberRoleValidator(),
    validate,
    updateMemberRole
  )
  .delete(validateProjectPermission([UserRolesEnum.ADMIN]), deleteMember);

export default router;
