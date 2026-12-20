import mongoose, { Schema } from "mongoose";
import {
  AvailableIssuePriorities,
  AvailableIssueTypes,
  IssuePriorityEnum,
  IssueTypeEnum,
  TaskStatusEnum,
} from "../utils/constants.js";

const taskSchema = new Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    project: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    issueNumber: {
      type: Number,
      min: 1,
    },
    issueKey: {
      type: String,
      trim: true,
      uppercase: true,
    },
    issueType: {
      type: String,
      enum: AvailableIssueTypes,
      default: IssueTypeEnum.TASK,
    },
    priority: {
      type: String,
      enum: AvailableIssuePriorities,
      default: IssuePriorityEnum.MEDIUM,
    },
    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    assignedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reporter: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    epic: {
      type: Schema.Types.ObjectId,
      ref: "Task",
      default: null,
    },
    sprint: {
      type: Schema.Types.ObjectId,
      ref: "Sprint",
      default: null,
    },
    rank: {
      type: Number,
      default: 1000,
    },
    storyPoints: {
      type: Number,
      min: 0,
      max: 1000,
      default: null,
    },
    originalEstimateMinutes: {
      type: Number,
      min: 0,
      default: null,
    },
    remainingEstimateMinutes: {
      type: Number,
      min: 0,
      default: null,
    },
    timeSpentMinutes: {
      type: Number,
      min: 0,
      default: 0,
    },
    labels: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length <= 20,
        message: "An issue may have at most 20 labels",
      },
    },
    components: {
      type: [{ type: Schema.Types.ObjectId, ref: "Component" }],
      default: [],
    },
    fixVersions: {
      type: [{ type: Schema.Types.ObjectId, ref: "Version" }],
      default: [],
    },
    affectedVersions: {
      type: [{ type: Schema.Types.ObjectId, ref: "Version" }],
      default: [],
    },
    watchers: {
      type: [{ type: Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
    startDate: {
      type: Date,
      default: null,
    },
    dueDate: {
      type: Date,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    environment: {
      type: String,
      trim: true,
      maxlength: 2000,
    },
    status: {
      type: String,
      required: true,
      trim: true,
      default: TaskStatusEnum.TODO,
    },
    attachments: {
      type: [
        {
          url: {
            type: String,
            required: true,
          },
          key: {
            type: String,
          },
          mimetype: {
            type: String,
            required: true,
          },
          size: {
            type: Number,
            required: true,
          },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

taskSchema.index(
  { project: 1, issueKey: 1 },
  { unique: true, partialFilterExpression: { issueKey: { $type: "string" } } }
);
taskSchema.index(
  { project: 1, issueNumber: 1 },
  { unique: true, partialFilterExpression: { issueNumber: { $type: "number" } } }
);
taskSchema.index({ project: 1, status: 1, rank: 1 });
taskSchema.index({ project: 1, createdAt: -1 });
taskSchema.index({ project: 1, status: 1 });
taskSchema.index({ assignedTo: 1 });

export const Task = mongoose.model("Task", taskSchema);
