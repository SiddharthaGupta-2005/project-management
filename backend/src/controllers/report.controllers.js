import mongoose from "mongoose";
import { IssueActivity } from "../models/issue-activity.models.js";
import { Project } from "../models/project.models.js";
import { Sprint } from "../models/sprint.models.js";
import { Task } from "../models/task.models.js";
import { ApiError } from "../utils/api-error.js";
import { ApiResponse } from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  SprintStatusEnum,
  StatusCategoryEnum,
} from "../utils/constants.js";

const toDayKey = (d) => new Date(d).toISOString().slice(0, 10);

const getCategoryByStatus = (project) => {
  const cols =
    Array.isArray(project?.workflowColumns) && project.workflowColumns.length > 0
      ? project.workflowColumns
      : DEFAULT_WORKFLOW_COLUMNS;
  return new Map(cols.map((c) => [c.id, c.category]));
};

const getBurndownReport = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const { sprintId } = req.query || {};

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  let sprint = null;

  if (sprintId) {
    if (!mongoose.Types.ObjectId.isValid(sprintId)) {
      throw new ApiError(400, "Invalid sprint ID");
    }
    sprint = await Sprint.findOne({
      _id: new mongoose.Types.ObjectId(sprintId),
      project: projectObjectId,
    }).lean();
    if (!sprint) {
      throw new ApiError(404, "Sprint not found");
    }
  } else {
    sprint =
      (await Sprint.findOne({
        project: projectObjectId,
        status: SprintStatusEnum.ACTIVE,
      }).lean()) ||
      (await Sprint.findOne({
        project: projectObjectId,
        status: SprintStatusEnum.COMPLETED,
      })
        .sort({ completedAt: -1, createdAt: -1 })
        .lean());
  }

  if (!sprint) {
    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          { sprint: null, series: [] },
          "Burndown report fetched successfully"
        )
      );
  }

  const start = sprint.startDate ? new Date(sprint.startDate) : new Date(sprint.createdAt);
  const end = sprint.endDate
    ? new Date(sprint.endDate)
    : new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000);

  const dayMs = 24 * 60 * 60 * 1000;
  const totalDays = Math.min(
    60,
    Math.max(1, Math.round((end.getTime() - start.getTime()) / dayMs) + 1)
  );

  const tasks = await Task.find({
    project: projectObjectId,
    sprint: sprint._id,
  })
    .select("_id status storyPoints resolvedAt")
    .lean();

  const catByStatus = getCategoryByStatus(project);
  const currentTotalPoints = tasks.reduce(
    (sum, t) => sum + (Number(t.storyPoints) || 0),
    0
  );
  const initialPoints =
    sprint.committedPoints > 0 ? sprint.committedPoints : currentTotalPoints;

  const taskPointsMap = new Map(
    tasks.map((t) => [t._id.toString(), Number(t.storyPoints) || 0])
  );

  const taskIds = tasks.map((t) => t._id);
  const activities =
    taskIds.length > 0
      ? await IssueActivity.find({
          project: projectObjectId,
          task: { $in: taskIds },
          action: "updated",
          "changes.field": "status",
        })
          .sort({ createdAt: 1 })
          .lean()
      : [];

  // Map dayKey -> net points completed on that day
  const deltaByDay = new Map();
  const tasksWithStatusHistory = new Set();

  for (const act of activities) {
    const tId = act.task.toString();
    const pts = taskPointsMap.get(tId) || 0;
    const statusChange = (act.changes || []).find((c) => c.field === "status");
    if (!statusChange || pts === 0) continue;

    tasksWithStatusHistory.add(tId);
    const fromCat = catByStatus.get(statusChange.from) || StatusCategoryEnum.TODO;
    const toCat = catByStatus.get(statusChange.to) || StatusCategoryEnum.TODO;
    const dayKey = toDayKey(act.createdAt);

    if (fromCat !== StatusCategoryEnum.DONE && toCat === StatusCategoryEnum.DONE) {
      deltaByDay.set(dayKey, (deltaByDay.get(dayKey) || 0) + pts);
    } else if (
      fromCat === StatusCategoryEnum.DONE &&
      toCat !== StatusCategoryEnum.DONE
    ) {
      deltaByDay.set(dayKey, (deltaByDay.get(dayKey) || 0) - pts);
    }
  }

  // Fallback for tasks marked done without status activity (e.g. created directly as done)
  for (const t of tasks) {
    const tId = t._id.toString();
    const cat = catByStatus.get(t.status) || StatusCategoryEnum.TODO;
    if (
      cat === StatusCategoryEnum.DONE &&
      !tasksWithStatusHistory.has(tId) &&
      t.resolvedAt
    ) {
      const pts = Number(t.storyPoints) || 0;
      const dayKey = toDayKey(t.resolvedAt);
      deltaByDay.set(dayKey, (deltaByDay.get(dayKey) || 0) + pts);
    }
  }

  const todayKey = toDayKey(new Date());
  const series = [];
  let cumulativeDone = 0;

  // Include any completions that happened on or before day 0
  const day0Key = toDayKey(start);
  for (const [k, v] of deltaByDay.entries()) {
    if (k < day0Key) cumulativeDone += v;
  }

  for (let i = 0; i < totalDays; i++) {
    const d = new Date(start.getTime() + i * dayMs);
    const key = toDayKey(d);
    const idealRemaining =
      totalDays === 1
        ? 0
        : Math.max(
            0,
            Math.round(
              (initialPoints - (initialPoints * i) / (totalDays - 1)) * 10
            ) / 10
          );

    if (deltaByDay.has(key)) {
      cumulativeDone += deltaByDay.get(key);
    }

    const actualRemaining =
      key <= todayKey
        ? Math.max(0, Math.round((initialPoints - cumulativeDone) * 10) / 10)
        : null;

    series.push({
      date: key,
      idealRemaining,
      actualRemaining,
    });
  }

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { sprint, series },
        "Burndown report fetched successfully"
      )
    );
});

const getVelocityReport = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const project = await Project.findById(projectId).select("_id");
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const sprints = await Sprint.find({
    project: new mongoose.Types.ObjectId(projectId),
    status: SprintStatusEnum.COMPLETED,
  })
    .sort({ completedAt: -1, createdAt: -1 })
    .limit(6)
    .lean();

  const data = sprints.reverse().map((s) => ({
    sprintId: s._id,
    name: s.name,
    committedPoints: s.committedPoints || 0,
    completedPoints: s.completedPoints || 0,
    startDate: s.startDate,
    completedAt: s.completedAt,
  }));

  return res
    .status(200)
    .json(new ApiResponse(200, data, "Velocity report fetched successfully"));
});

const getCumulativeReport = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const days = Math.min(60, Math.max(1, Number(req.query?.days) || 14));

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const catByStatus = getCategoryByStatus(project);
  const tasks = await Task.find({ project: projectObjectId })
    .select("status createdAt resolvedAt")
    .lean();

  const dayMs = 24 * 60 * 60 * 1000;
  const today = new Date();
  const series = [];

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * dayMs);
    const key = toDayKey(d);
    const endOfDay = new Date(`${key}T23:59:59.999Z`).getTime();

    const counts = { date: key, todo: 0, in_progress: 0, done: 0 };
    for (const t of tasks) {
      if (new Date(t.createdAt).getTime() > endOfDay) continue;
      if (t.resolvedAt && new Date(t.resolvedAt).getTime() <= endOfDay) {
        counts.done += 1;
      } else {
        const currentCat = catByStatus.get(t.status) || StatusCategoryEnum.TODO;
        if (currentCat === StatusCategoryEnum.DONE && !t.resolvedAt) {
          counts.done += 1;
        } else if (currentCat === StatusCategoryEnum.IN_PROGRESS) {
          counts.in_progress += 1;
        } else {
          counts.todo += 1;
        }
      }
    }
    series.push(counts);
  }

  return res
    .status(200)
    .json(
      new ApiResponse(200, series, "Cumulative report fetched successfully")
    );
});

export { getBurndownReport, getVelocityReport, getCumulativeReport };
