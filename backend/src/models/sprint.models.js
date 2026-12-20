import mongoose, { Schema } from "mongoose";
import { AvailableSprintStatuses, SprintStatusEnum } from "../utils/constants.js";

const sprintSchema = new Schema(
  {
    project: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    goal: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    status: {
      type: String,
      enum: AvailableSprintStatuses,
      default: SprintStatusEnum.PLANNED,
    },
    startDate: {
      type: Date,
      default: null,
    },
    endDate: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    committedPoints: {
      type: Number,
      default: 0,
      min: 0,
    },
    completedPoints: {
      type: Number,
      default: 0,
      min: 0,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

sprintSchema.index(
  { project: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: SprintStatusEnum.ACTIVE },
  }
);
sprintSchema.index({ project: 1, createdAt: -1 });

export const Sprint = mongoose.model("Sprint", sprintSchema);
