import mongoose, { Schema } from "mongoose";
import {
  AvailableComponentDefaultAssignees,
  ComponentDefaultAssigneeEnum,
} from "../utils/constants.js";

const componentSchema = new Schema(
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
    lead: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    defaultAssigneeType: {
      type: String,
      enum: AvailableComponentDefaultAssignees,
      default: ComponentDefaultAssigneeEnum.PROJECT_DEFAULT,
    },
  },
  { timestamps: true }
);

componentSchema.index({ project: 1, name: 1 }, { unique: true });

export const Component = mongoose.model("Component", componentSchema);
