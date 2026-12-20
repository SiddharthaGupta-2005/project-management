import mongoose from "mongoose";
import { Notification } from "../models/notification.models.js";
import { ApiError } from "../utils/api-error.js";
import {
  ApiResponse,
  buildPagination,
  parsePagination,
} from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";

const getNotifications = asyncHandler(async (req, res) => {
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);
  const { page, limit, skip } = parsePagination(req.query);

  const [total, unreadCount, notifications] = await Promise.all([
    Notification.countDocuments({ recipient: userObjectId }),
    Notification.countDocuments({ recipient: userObjectId, isRead: false }),
    Notification.find({ recipient: userObjectId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("actor", "username fullName avatar")
      .populate("project", "_id name key")
      .lean(),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { notifications, unreadCount },
        "Notifications fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const markNotificationRead = asyncHandler(async (req, res) => {
  const { notificationId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(notificationId)) {
    throw new ApiError(400, "Invalid notification ID");
  }

  const notification = await Notification.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(notificationId),
      recipient: new mongoose.Types.ObjectId(req.user._id),
    },
    { $set: { isRead: true } },
    { returnDocument: "after" }
  );

  if (!notification) {
    throw new ApiError(404, "Notification not found");
  }

  return res
    .status(200)
    .json(
      new ApiResponse(200, notification, "Notification marked as read")
    );
});

const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);
  const result = await Notification.updateMany(
    { recipient: userObjectId, isRead: false },
    { $set: { isRead: true } }
  );

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { modifiedCount: result.modifiedCount || 0 },
        "All notifications marked as read"
      )
    );
});

export {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};
