import mongoose, { Schema } from "mongoose";
import { IssueLinkTypeEnum } from "../utils/constants.js";

const issueLinkSchema = new Schema(
  {
    project: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },
    sourceTask: {
      type: Schema.Types.ObjectId,
      ref: "Task",
      required: true,
    },
    targetTask: {
      type: Schema.Types.ObjectId,
      ref: "Task",
      required: true,
    },
    linkType: {
      type: String,
      enum: [
        IssueLinkTypeEnum.BLOCKS,
        IssueLinkTypeEnum.RELATES_TO,
        IssueLinkTypeEnum.DUPLICATES,
      ],
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

issueLinkSchema.index(
  { sourceTask: 1, targetTask: 1, linkType: 1 },
  { unique: true }
);
issueLinkSchema.index({ targetTask: 1 });

export const IssueLink = mongoose.model("IssueLink", issueLinkSchema);
