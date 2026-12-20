import { Project, deriveProjectKeyBase } from "../models/project.models.js";
import { Task } from "../models/task.models.js";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  IssuePriorityEnum,
  IssueTypeEnum,
  ProjectTypeEnum,
} from "./constants.js";

/**
 * Generate a collision-free uppercase project key scoped to `createdBy`.
 */
export async function generateUniqueProjectKey(
  name,
  createdBy,
  excludeProjectId = null
) {
  const base = deriveProjectKeyBase(name);
  const existingFilter = { createdBy };
  if (excludeProjectId) {
    existingFilter._id = { $ne: excludeProjectId };
  }
  const existingProjects = await Project.find(existingFilter)
    .select("key")
    .lean();
  const usedKeys = new Set(
    existingProjects.map((p) => (p.key ? String(p.key).toUpperCase() : ""))
  );

  if (!usedKeys.has(base)) {
    return base;
  }

  let suffix = 2;
  while (suffix < 10000) {
    const suffixStr = String(suffix);
    const candidate = `${base.slice(0, 10 - suffixStr.length)}${suffixStr}`;
    if (!usedKeys.has(candidate)) {
      return candidate;
    }
    suffix += 1;
  }

  throw new Error("Unable to generate a unique project key");
}

/**
 * Idempotently backfill Jira fields on existing Projects and Tasks.
 */
export async function ensureJiraBackfill() {
  const projects = await Project.find({}).sort({ createdAt: 1, _id: 1 }).lean();
  let updatedProjects = 0;
  let updatedTasks = 0;

  for (const project of projects) {
    const projectUpdates = {};

    if (!project.key || !/^[A-Z][A-Z0-9]{1,9}$/.test(project.key)) {
      projectUpdates.key = await generateUniqueProjectKey(
        project.name,
        project.createdBy,
        project._id
      );
    }

    if (
      !Array.isArray(project.workflowColumns) ||
      project.workflowColumns.length === 0
    ) {
      projectUpdates.workflowColumns = DEFAULT_WORKFLOW_COLUMNS.map((col) => ({
        ...col,
      }));
    }

    if (!project.projectType) {
      projectUpdates.projectType = ProjectTypeEnum.SCRUM;
    }

    const effectiveKey = projectUpdates.key || project.key;

    if (Object.keys(projectUpdates).length > 0) {
      await Project.updateOne({ _id: project._id }, { $set: projectUpdates });
      updatedProjects += 1;
    }

    const tasksNeedingBackfill = await Task.find({
      project: project._id,
      $or: [
        { issueNumber: { $exists: false } },
        { issueNumber: null },
        { issueKey: { $exists: false } },
        { issueKey: null },
        { issueKey: "" },
      ],
    })
      .sort({ createdAt: 1, _id: 1 })
      .lean();

    if (tasksNeedingBackfill.length > 0) {
      const highestTask = await Task.findOne({
        project: project._id,
        issueNumber: { $type: "number" },
      })
        .sort({ issueNumber: -1 })
        .select("issueNumber")
        .lean();

      let nextSeq = Math.max(
        project.issueSequence || 0,
        highestTask?.issueNumber || 0
      );

      for (const task of tasksNeedingBackfill) {
        const taskUpdates = {};
        let issueNumber = task.issueNumber;
        if (!issueNumber) {
          nextSeq += 1;
          issueNumber = nextSeq;
          taskUpdates.issueNumber = issueNumber;
        }
        if (!task.issueKey) {
          taskUpdates.issueKey = `${effectiveKey}-${issueNumber}`;
        }
        if (!task.reporter && task.assignedBy) {
          taskUpdates.reporter = task.assignedBy;
        }
        if (!task.issueType) {
          taskUpdates.issueType = IssueTypeEnum.TASK;
        }
        if (!task.priority) {
          taskUpdates.priority = IssuePriorityEnum.MEDIUM;
        }
        if (typeof task.rank !== "number") {
          taskUpdates.rank = issueNumber * 1000;
        }
        await Task.updateOne({ _id: task._id }, { $set: taskUpdates });
        updatedTasks += 1;
      }

      if ((project.issueSequence || 0) < nextSeq) {
        await Project.updateOne(
          { _id: project._id },
          { $set: { issueSequence: nextSeq } }
        );
      }
    }
  }

  return { updatedProjects, updatedTasks };
}
