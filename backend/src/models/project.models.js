import mongoose, { Schema } from "mongoose";
import {
  AvailableProjectTypes,
  AvailableStatusCategories,
  DEFAULT_WORKFLOW_COLUMNS,
  ProjectTypeEnum,
} from "../utils/constants.js";

export function deriveProjectKeyBase(name) {
  const words = String(name || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let base = "";
  if (words.length >= 2) {
    base = words.map((w) => w[0]).join("").slice(0, 6);
  } else if (words.length === 1) {
    base = words[0].slice(0, 4);
  }

  base = base.replace(/^[^A-Z]+/, "");
  if (base.length < 2) {
    const alnum = String(name || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const lettersOnly = alnum.replace(/^[^A-Z]+/, "");
    base = (lettersOnly || "PRJ").slice(0, 4);
    if (base.length < 2) {
      base = `${base}PJ`.slice(0, 3);
    }
  }
  return base.slice(0, 10);
}

const workflowColumnSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      trim: true,
      match: /^[a-z0-9_]{1,40}$/,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    category: {
      type: String,
      enum: AvailableStatusCategories,
      required: true,
    },
    wipLimit: {
      type: Number,
      default: null,
      min: 1,
    },
    order: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

const projectSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      match: /^[A-Z][A-Z0-9]{1,9}$/,
      default: function () {
        return this.name ? deriveProjectKeyBase(this.name) : undefined;
      },
    },
    description: {
      type: String,
      trim: true,
    },
    projectType: {
      type: String,
      enum: AvailableProjectTypes,
      default: ProjectTypeEnum.SCRUM,
    },
    issueSequence: {
      type: Number,
      default: 0,
      min: 0,
    },
    workflowColumns: {
      type: [workflowColumnSchema],
      default: () => DEFAULT_WORKFLOW_COLUMNS.map((col) => ({ ...col })),
    },
    labels: {
      type: [String],
      default: [],
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

projectSchema.pre("validate", function () {
  if (!this.key && this.name) {
    this.key = deriveProjectKeyBase(this.name);
  }
  if (typeof this.key === "string") {
    this.key = this.key.trim().toUpperCase();
  }
});

projectSchema.index({ name: 1, createdBy: 1 }, { unique: true });
projectSchema.index(
  { key: 1, createdBy: 1 },
  { unique: true, partialFilterExpression: { key: { $type: "string" } } }
);

export const Project = mongoose.model("Project", projectSchema);
