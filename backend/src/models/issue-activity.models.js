import mongoose, { Schema } from "mongoose";

const activityChangeSchema = new Schema(
  {
    field: {
      type: String,
      required: true,
      trim: true,
    },
    from: {
      type: Schema.Types.Mixed,
      default: null,
    },
    to: {
      type: Schema.Types.Mixed,
      default: null,
    },
    fromDisplay: {
      type: String,
      default: undefined,
    },
    toDisplay: {
      type: String,
      default: undefined,
    },
  },
  { _id: false }
);

const issueActivitySchema = new Schema(
  {
    task: {
      type: Schema.Types.ObjectId,
      ref: "Task",
      required: true,
      index: true,
    },
    project: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    actor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    action: {
      type: String,
      enum: [
        "created",
        "updated",
        "commented",
        "linked",
        "unlinked",
        "worklog_added",
        "worklog_deleted",
        "attachment_added",
        "attachment_removed",
      ],
      required: true,
    },
    changes: {
      type: [activityChangeSchema],
      default: [],
    },
  },
  { timestamps: true }
);

issueActivitySchema.index({ task: 1, createdAt: -1 });
issueActivitySchema.index({ project: 1, createdAt: -1 });

export const IssueActivity = mongoose.model(
  "IssueActivity",
  issueActivitySchema
);
