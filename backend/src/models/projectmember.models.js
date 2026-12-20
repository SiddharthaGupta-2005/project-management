import mongoose, { Schema } from "mongoose";
import { AvailableUserRoles, UserRolesEnum } from "../utils/constants.js";

const projectMemberSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    project: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },
    role: {
      type: String,
      enum: AvailableUserRoles,
      default: UserRolesEnum.MEMBER,
    },
  },
  { timestamps: true }
);

projectMemberSchema.index({ user: 1, project: 1 }, { unique: true });
projectMemberSchema.index({ project: 1, createdAt: 1 });

export const ProjectMember = mongoose.model(
  "ProjectMember",
  projectMemberSchema
);
