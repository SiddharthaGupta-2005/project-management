import mongoose, { Schema } from "mongoose";

const savedFilterSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    project: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      default: null,
      index: true,
    },
    jql: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    filterParams: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
    isSharedWithProject: {
      type: Boolean,
      default: false,
    },
    starredBy: {
      type: [{ type: Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
  },
  { timestamps: true }
);

savedFilterSchema.index({ owner: 1, createdAt: -1 });

export const SavedFilter = mongoose.model("SavedFilter", savedFilterSchema);
