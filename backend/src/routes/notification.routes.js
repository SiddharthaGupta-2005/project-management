import { Router } from "express";
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from "../controllers/notification.controllers.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validator.middleware.js";
import { paginationQueryValidator } from "../validators/index.js";

const router = Router();

router.use(verifyJWT);

router
  .route("/")
  .get(paginationQueryValidator(), validate, getNotifications);

router.route("/mark-all-read").post(markAllNotificationsRead);

router.route("/:notificationId/read").patch(markNotificationRead);

export default router;
