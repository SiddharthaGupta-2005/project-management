import mongoose, { Schema } from "mongoose";

export const NotificationTypeEnum = {
  ASSIGNED: "assigned",
  MENTIONED: "mentioned",
  COMMENTED: "commented",
  STATUS_CHANGED: "status_changed",
  SPRINT_STARTED: "sprint_started",
  SPRINT_COMPLETED: "sprint_completed",
};

export const AvailableNotificationTypes = Object.values(NotificationTypeEnum);

const notificationSchema = new Schema(
  {
    recipient: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    project: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    task: {
      type: Schema.Types.ObjectId,
      ref: "Task",
      default: null,
    },
    issueKey: {
      type: String,
      trim: true,
      default: "",
    },
    type: {
      type: String,
      enum: AvailableNotificationTypes,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    body: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    link: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    isRead: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ project: 1 });
notificationSchema.index({ task: 1 });

export const Notification = mongoose.model("Notification", notificationSchema);
