import mongoose, { Schema } from "mongoose";
import {
  AvailableVersionStatuses,
  VersionStatusEnum,
} from "../utils/constants.js";

const versionSchema = new Schema(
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
      maxlength: 80,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    status: {
      type: String,
      enum: AvailableVersionStatuses,
      default: VersionStatusEnum.UNRELEASED,
    },
    startDate: {
      type: Date,
      default: null,
    },
    releaseDate: {
      type: Date,
      default: null,
    },
    releasedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

versionSchema.index({ project: 1, name: 1 }, { unique: true });

export const Version = mongoose.model("Version", versionSchema);
