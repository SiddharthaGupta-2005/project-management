import mongoose from "mongoose";
import { Project } from "../models/project.models.js";
import { ProjectMember } from "../models/projectmember.models.js";
import { Sprint } from "../models/sprint.models.js";
import { Task } from "../models/task.models.js";
import { NotificationTypeEnum } from "../models/notification.models.js";
import { dispatchNotifications } from "../utils/notifications.js";
import { ApiError } from "../utils/api-error.js";
import { ApiResponse } from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  SprintStatusEnum,
  StatusCategoryEnum,
} from "../utils/constants.js";

const getDoneStatuses = (project) => {
  const cols =
    Array.isArray(project?.workflowColumns) && project.workflowColumns.length > 0
      ? project.workflowColumns
      : DEFAULT_WORKFLOW_COLUMNS;
  return new Set(
    cols.filter((c) => c.category === StatusCategoryEnum.DONE).map((c) => c.id)
  );
};

const getSprints = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const project = await Project.findById(projectId).select("_id");
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const sprints = await Sprint.find({
    project: new mongoose.Types.ObjectId(projectId),
  })
    .sort({ createdAt: -1 })
    .lean();

  return res
    .status(200)
    .json(new ApiResponse(200, sprints, "Sprints fetched successfully"));
});

const createSprint = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const { name, goal, startDate, endDate } = req.body;

  const project = await Project.findById(projectId).select("_id");
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const sprint = await Sprint.create({
    project: project._id,
    name: name.trim(),
    goal: typeof goal === "string" ? goal.trim() : "",
    startDate: startDate ? new Date(startDate) : null,
    endDate: endDate ? new Date(endDate) : null,
    createdBy: new mongoose.Types.ObjectId(req.user._id),
  });

  return res
    .status(201)
    .json(new ApiResponse(201, sprint, "Sprint created successfully"));
});

const updateSprint = asyncHandler(async (req, res) => {
  const { projectId, sprintId } = req.params;
  const { name, goal, startDate, endDate } = req.body;

  if (!mongoose.Types.ObjectId.isValid(sprintId)) {
    throw new ApiError(400, "Invalid sprint ID");
  }

  const sprint = await Sprint.findOne({
    _id: new mongoose.Types.ObjectId(sprintId),
    project: new mongoose.Types.ObjectId(projectId),
  });
  if (!sprint) {
    throw new ApiError(404, "Sprint not found");
  }

  if (name !== undefined) sprint.name = name.trim();
  if (goal !== undefined) sprint.goal = String(goal).trim();
  if (startDate !== undefined) {
    sprint.startDate = startDate ? new Date(startDate) : null;
  }
  if (endDate !== undefined) {
    sprint.endDate = endDate ? new Date(endDate) : null;
  }

  await sprint.save();

  return res
    .status(200)
    .json(new ApiResponse(200, sprint, "Sprint updated successfully"));
});

const deleteSprint = asyncHandler(async (req, res) => {
  const { projectId, sprintId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(sprintId)) {
    throw new ApiError(400, "Invalid sprint ID");
  }

  const sprintObjectId = new mongoose.Types.ObjectId(sprintId);
  const projectObjectId = new mongoose.Types.ObjectId(projectId);

  const sprint = await Sprint.findOneAndDelete({
    _id: sprintObjectId,
    project: projectObjectId,
  });
  if (!sprint) {
    throw new ApiError(404, "Sprint not found");
  }

  await Task.updateMany(
    { project: projectObjectId, sprint: sprintObjectId },
    { $set: { sprint: null } }
  );

  return res
    .status(200)
    .json(new ApiResponse(200, sprint, "Sprint deleted successfully"));
});

const startSprint = asyncHandler(async (req, res) => {
  const { projectId, sprintId } = req.params;
  const { startDate, endDate, goal } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(sprintId)) {
    throw new ApiError(400, "Invalid sprint ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const sprintObjectId = new mongoose.Types.ObjectId(sprintId);

  const sprint = await Sprint.findOne({
    _id: sprintObjectId,
    project: projectObjectId,
  });
  if (!sprint) {
    throw new ApiError(404, "Sprint not found");
  }
  if (sprint.status !== SprintStatusEnum.PLANNED) {
    throw new ApiError(400, "Only planned sprints can be started");
  }

  const existingActive = await Sprint.findOne({
    project: projectObjectId,
    status: SprintStatusEnum.ACTIVE,
  });
  if (existingActive) {
    throw new ApiError(
      409,
      "Another sprint is already active in this project"
    );
  }

  const sprintTasks = await Task.find({
    project: projectObjectId,
    sprint: sprintObjectId,
  })
    .select("storyPoints")
    .lean();

  const committedPoints = sprintTasks.reduce(
    (sum, t) => sum + (Number(t.storyPoints) || 0),
    0
  );

  const start = startDate ? new Date(startDate) : sprint.startDate || new Date();
  const end =
    endDate
      ? new Date(endDate)
      : sprint.endDate || new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000);

  sprint.status = SprintStatusEnum.ACTIVE;
  sprint.startDate = start;
  sprint.endDate = end;
  if (goal !== undefined) sprint.goal = String(goal).trim();
  sprint.committedPoints = committedPoints;

  try {
    await sprint.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(
        409,
        "Another sprint is already active in this project"
      );
    }
    throw error;
  }

  ProjectMember.find({ project: projectObjectId })
    .select("user")
    .lean()
    .then((members) =>
      dispatchNotifications({
        recipients: members.map((m) => m.user),
        actorId: req.user._id,
        projectId,
        type: NotificationTypeEnum.SPRINT_STARTED,
        title: `Sprint "${sprint.name}" started`,
        body: sprint.goal || `${sprintTasks.length} issues in sprint`,
        link: `/projects/${projectId}`,
      })
    )
    .catch(() => {});

  return res
    .status(200)
    .json(new ApiResponse(200, sprint, "Sprint started successfully"));
});

const completeSprint = asyncHandler(async (req, res) => {
  const { projectId, sprintId } = req.params;
  const { moveIncompleteToSprintId } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(sprintId)) {
    throw new ApiError(400, "Invalid sprint ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const sprintObjectId = new mongoose.Types.ObjectId(sprintId);

  const [project, sprint] = await Promise.all([
    Project.findById(projectId),
    Sprint.findOne({ _id: sprintObjectId, project: projectObjectId }),
  ]);

  if (!project || !sprint) {
    throw new ApiError(404, "Sprint not found");
  }
  if (sprint.status !== SprintStatusEnum.ACTIVE) {
    throw new ApiError(400, "Only active sprints can be completed");
  }

  let targetSprintId = null;
  if (
    moveIncompleteToSprintId !== undefined &&
    moveIncompleteToSprintId !== null &&
    moveIncompleteToSprintId !== ""
  ) {
    if (!mongoose.Types.ObjectId.isValid(moveIncompleteToSprintId)) {
      throw new ApiError(400, "Invalid destination sprint ID");
    }
    if (moveIncompleteToSprintId === sprintId) {
      throw new ApiError(400, "Cannot move incomplete issues to the same sprint");
    }
    const targetSprint = await Sprint.findOne({
      _id: new mongoose.Types.ObjectId(moveIncompleteToSprintId),
      project: projectObjectId,
    });
    if (!targetSprint || targetSprint.status === SprintStatusEnum.COMPLETED) {
      throw new ApiError(
        400,
        "Destination sprint must be a planned sprint in this project"
      );
    }
    targetSprintId = targetSprint._id;
  }

  const doneStatuses = getDoneStatuses(project);
  const sprintTasks = await Task.find({
    project: projectObjectId,
    sprint: sprintObjectId,
  })
    .select("_id status storyPoints")
    .lean();

  let completedPoints = 0;
  const incompleteTaskIds = [];
  for (const t of sprintTasks) {
    if (doneStatuses.has(t.status)) {
      completedPoints += Number(t.storyPoints) || 0;
    } else {
      incompleteTaskIds.push(t._id);
    }
  }

  if (incompleteTaskIds.length > 0) {
    await Task.updateMany(
      { _id: { $in: incompleteTaskIds } },
      { $set: { sprint: targetSprintId } }
    );
  }

  sprint.status = SprintStatusEnum.COMPLETED;
  sprint.completedAt = new Date();
  sprint.completedPoints = completedPoints;
  await sprint.save();

  ProjectMember.find({ project: projectObjectId })
    .select("user")
    .lean()
    .then((members) =>
      dispatchNotifications({
        recipients: members.map((m) => m.user),
        actorId: req.user._id,
        projectId,
        type: NotificationTypeEnum.SPRINT_COMPLETED,
        title: `Sprint "${sprint.name}" completed`,
        body: `${completedPoints} story points completed`,
        link: `/projects/${projectId}`,
      })
    )
    .catch(() => {});

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        sprint,
        completedCount: sprintTasks.length - incompleteTaskIds.length,
        movedIncompleteCount: incompleteTaskIds.length,
        movedToSprintId: targetSprintId,
      },
      "Sprint completed successfully"
    )
  );
});

const getSprintMetrics = asyncHandler(async (req, res) => {
  const { projectId, sprintId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(sprintId)) {
    throw new ApiError(400, "Invalid sprint ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const sprintObjectId = new mongoose.Types.ObjectId(sprintId);

  const [project, sprint, tasks] = await Promise.all([
    Project.findById(projectId),
    Sprint.findOne({ _id: sprintObjectId, project: projectObjectId }).lean(),
    Task.find({ project: projectObjectId, sprint: sprintObjectId })
      .select("status storyPoints")
      .lean(),
  ]);

  if (!project || !sprint) {
    throw new ApiError(404, "Sprint not found");
  }

  const cols =
    Array.isArray(project.workflowColumns) && project.workflowColumns.length > 0
      ? project.workflowColumns
      : DEFAULT_WORKFLOW_COLUMNS;
  const catByStatus = new Map(cols.map((c) => [c.id, c.category]));

  const byCategory = { todo: 0, in_progress: 0, done: 0 };
  let totalPoints = 0;
  let completedPoints = 0;
  let completedIssues = 0;

  for (const t of tasks) {
    const cat = catByStatus.get(t.status) || StatusCategoryEnum.TODO;
    byCategory[cat] = (byCategory[cat] || 0) + 1;
    const pts = Number(t.storyPoints) || 0;
    totalPoints += pts;
    if (cat === StatusCategoryEnum.DONE) {
      completedIssues += 1;
      completedPoints += pts;
    }
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        sprint,
        totalIssues: tasks.length,
        completedIssues,
        incompleteIssues: tasks.length - completedIssues,
        totalPoints,
        completedPoints,
        remainingPoints: totalPoints - completedPoints,
        byCategory,
      },
      "Sprint metrics fetched successfully"
    )
  );
});

export {
  getSprints,
  createSprint,
  updateSprint,
  deleteSprint,
  startSprint,
  completeSprint,
  getSprintMetrics,
};
