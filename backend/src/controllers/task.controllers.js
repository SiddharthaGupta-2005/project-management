import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { Project } from "../models/project.models.js";
import { ProjectMember } from "../models/projectmember.models.js";
import { Task } from "../models/task.models.js";
import { SubTask } from "../models/subtask.models.js";
import { User } from "../models/user.models.js";
import { IssueComment } from "../models/issue-comment.models.js";
import { IssueActivity } from "../models/issue-activity.models.js";
import { IssueLink } from "../models/issue-link.models.js";
import { Worklog } from "../models/worklog.models.js";
import { Sprint } from "../models/sprint.models.js";
import {
  Notification,
  NotificationTypeEnum,
} from "../models/notification.models.js";
import { dispatchNotifications } from "../utils/notifications.js";
import { ApiError } from "../utils/api-error.js";
import {
  ApiResponse,
  buildPagination,
  parsePagination,
} from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  IssueLinkTypeEnum,
  IssuePriorityEnum,
  IssueTypeEnum,
  StatusCategoryEnum,
  TaskStatusEnum,
  UserRolesEnum,
} from "../utils/constants.js";
import {
  cleanupRequestFilesSync,
  deleteFilesFromDisk,
  extractFilenameFromAttachmentUrl,
  getSignedAttachmentDownloadUrl,
  getUploadDir,
  isObjectStorageEnabled,
  uploadAttachmentsToStorage,
} from "../utils/storage.js";

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseLabelsInput = (labels) => {
  let arr = labels;
  if (typeof arr === "string") {
    try {
      const parsed = JSON.parse(arr);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      return null;
    }
  }
  if (!Array.isArray(arr)) return null;
  return Array.from(
    new Set(arr.map((l) => String(l).trim()).filter(Boolean))
  ).slice(0, 20);
};

const getWorkflowMaps = (project) => {
  const cols =
    Array.isArray(project?.workflowColumns) && project.workflowColumns.length > 0
      ? project.workflowColumns
      : DEFAULT_WORKFLOW_COLUMNS;
  const validStatuses = new Set(cols.map((c) => c.id));
  const doneStatuses = new Set(
    cols.filter((c) => c.category === StatusCategoryEnum.DONE).map((c) => c.id)
  );
  const defaultStatus = cols[0]?.id || TaskStatusEnum.TODO;
  return { validStatuses, doneStatuses, defaultStatus };
};

const validateEpicReference = async ({
  projectId,
  epicId,
  issueType,
  currentTaskId = null,
}) => {
  if (epicId === undefined || epicId === null || epicId === "") {
    return null;
  }
  if (!mongoose.Types.ObjectId.isValid(epicId)) {
    throw new ApiError(400, "Invalid epic ID");
  }
  if (currentTaskId && String(epicId) === String(currentTaskId)) {
    throw new ApiError(400, "An issue cannot be its own epic");
  }
  if (issueType === IssueTypeEnum.EPIC) {
    throw new ApiError(400, "An epic cannot have a parent epic");
  }
  const epicTask = await Task.findOne({
    _id: new mongoose.Types.ObjectId(epicId),
    project: new mongoose.Types.ObjectId(projectId),
  }).select("_id issueType");
  if (!epicTask) {
    throw new ApiError(404, "Epic not found in this project");
  }
  if (epicTask.issueType !== IssueTypeEnum.EPIC) {
    throw new ApiError(400, "Parent epic must have issueType 'epic'");
  }
  return epicTask._id;
};

const resolveMentions = async (projectId, bodyText) => {
  const matches = String(bodyText || "").match(/@([a-z0-9_-]{3,32})/gi);
  if (!matches || matches.length === 0) return [];
  const usernames = Array.from(
    new Set(matches.map((m) => m.slice(1).toLowerCase()))
  );
  const users = await User.find({ username: { $in: usernames } })
    .select("_id")
    .lean();
  if (users.length === 0) return [];
  const memberships = await ProjectMember.find({
    project: new mongoose.Types.ObjectId(projectId),
    user: { $in: users.map((u) => u._id) },
  })
    .select("user")
    .lean();
  return memberships.map((m) => m.user);
};

const normalizeComparable = (val) => {
  if (val === undefined || val === null) return null;
  if (val instanceof Date) return val.toISOString();
  if (val instanceof mongoose.Types.ObjectId) return val.toString();
  if (Array.isArray(val)) return val.map(normalizeComparable);
  return val;
};

const TRACKED_DIFF_FIELDS = [
  "title",
  "description",
  "status",
  "assignedTo",
  "issueType",
  "priority",
  "epic",
  "sprint",
  "storyPoints",
  "originalEstimateMinutes",
  "remainingEstimateMinutes",
  "labels",
  "startDate",
  "dueDate",
  "environment",
];

const computeFieldDiffs = (before, after) => {
  const changes = [];
  for (const field of TRACKED_DIFF_FIELDS) {
    const prev = normalizeComparable(before[field]);
    const next = normalizeComparable(after[field]);
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      changes.push({ field, from: prev, to: next });
    }
  }
  return changes;
};

const getTasks = asyncHandler(async (req, res) => {
  const { projectId } = req.params;

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const { page, limit, skip } = parsePagination(req.query);
  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const filter = { project: projectObjectId };

  const { status, issueType, priority, assignedTo, epic, sprint, label, search, sortBy } =
    req.query || {};

  if (status) filter.status = String(status);
  if (issueType) filter.issueType = String(issueType);
  if (priority) filter.priority = String(priority);
  if (label) filter.labels = String(label);
  if (assignedTo === "unassigned") {
    filter.assignedTo = null;
  } else if (assignedTo && mongoose.Types.ObjectId.isValid(assignedTo)) {
    filter.assignedTo = new mongoose.Types.ObjectId(assignedTo);
  }
  if (epic && mongoose.Types.ObjectId.isValid(epic)) {
    filter.epic = new mongoose.Types.ObjectId(epic);
  }
  if (sprint === "backlog") {
    filter.sprint = null;
  } else if (sprint && mongoose.Types.ObjectId.isValid(sprint)) {
    filter.sprint = new mongoose.Types.ObjectId(sprint);
  }
  if (typeof search === "string" && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), "i");
    filter.$or = [{ title: rx }, { issueKey: rx }];
  }

  const sortMap = {
    rank: { rank: 1, createdAt: -1 },
    createdAt: { createdAt: -1 },
    updatedAt: { updatedAt: -1 },
  };
  const sortOrder = sortMap[sortBy] || { createdAt: -1 };

  const [total, tasks] = await Promise.all([
    Task.countDocuments(filter),
    Task.find(filter)
      .populate("assignedTo", "avatar username fullName email")
      .populate("assignedBy", "avatar username fullName email")
      .populate("reporter", "avatar username fullName email")
      .populate("epic", "_id title issueKey issueType")
      .populate("watchers", "avatar username fullName")
      .populate("sprint", "_id name status")
      .populate("components", "_id name")
      .populate("fixVersions", "_id name status")
      .sort(sortOrder)
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  let enrichedTasks = tasks;
  if (tasks.length > 0) {
    const taskIds = tasks.map((t) => t._id);
    const [commentCounts, subtaskStats] = await Promise.all([
      IssueComment.aggregate([
        { $match: { task: { $in: taskIds } } },
        { $group: { _id: "$task", count: { $sum: 1 } } },
      ]),
      SubTask.aggregate([
        { $match: { task: { $in: taskIds } } },
        {
          $group: {
            _id: "$task",
            total: { $sum: 1 },
            completed: { $sum: { $cond: ["$isCompleted", 1, 0] } },
          },
        },
      ]),
    ]);

    const commentMap = new Map(
      commentCounts.map((c) => [c._id.toString(), c.count])
    );
    const subtaskMap = new Map(
      subtaskStats.map((s) => [s._id.toString(), s])
    );

    enrichedTasks = tasks.map((t) => {
      const obj = { ...t };
      const idStr = obj._id.toString();
      const sub = subtaskMap.get(idStr);
      obj.commentCount = commentMap.get(idStr) || 0;
      obj.subtaskCount = sub?.total || 0;
      obj.completedSubtaskCount = sub?.completed || 0;
      return obj;
    });
  }

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        enrichedTasks,
        "Tasks fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const createTask = asyncHandler(async (req, res) => {
  const {
    title,
    description,
    assignedTo,
    status,
    issueType,
    priority,
    epic,
    storyPoints,
    originalEstimateMinutes,
    remainingEstimateMinutes,
    labels,
    startDate,
    dueDate,
    environment,
    sprint,
    components,
    fixVersions,
    affectedVersions,
  } = req.body;
  const { projectId } = req.params;

  const project = await Project.findById(projectId);
  if (!project) {
    cleanupRequestFilesSync(req);
    throw new ApiError(404, "Project not found");
  }

  const { validStatuses, doneStatuses, defaultStatus } =
    getWorkflowMaps(project);
  const resolvedStatus = status || defaultStatus;
  if (!validStatuses.has(resolvedStatus)) {
    cleanupRequestFilesSync(req);
    throw new ApiError(
      400,
      `Invalid status "${resolvedStatus}" for this project's workflow`
    );
  }

  let normalizedAssignedTo;
  if (assignedTo !== undefined && assignedTo !== "" && assignedTo !== null) {
    if (!mongoose.Types.ObjectId.isValid(assignedTo)) {
      cleanupRequestFilesSync(req);
      throw new ApiError(400, "Invalid assignee user ID");
    }
    const assigneeMember = await ProjectMember.findOne({
      project: new mongoose.Types.ObjectId(projectId),
      user: new mongoose.Types.ObjectId(assignedTo),
    });
    if (!assigneeMember) {
      cleanupRequestFilesSync(req);
      throw new ApiError(400, "Assignee must be a member of this project");
    }
    normalizedAssignedTo = new mongoose.Types.ObjectId(assignedTo);
  }

  let normalizedEpic = null;
  try {
    normalizedEpic = await validateEpicReference({
      projectId,
      epicId: epic,
      issueType: issueType || IssueTypeEnum.TASK,
    });
  } catch (error) {
    cleanupRequestFilesSync(req);
    throw error;
  }

  let normalizedSprint = null;
  if (sprint !== undefined && sprint !== "" && sprint !== null) {
    if (!mongoose.Types.ObjectId.isValid(sprint)) {
      cleanupRequestFilesSync(req);
      throw new ApiError(400, "Invalid sprint ID");
    }
    const sprintDoc = await Sprint.findOne({
      _id: new mongoose.Types.ObjectId(sprint),
      project: new mongoose.Types.ObjectId(projectId),
    }).select("_id");
    if (!sprintDoc) {
      cleanupRequestFilesSync(req);
      throw new ApiError(404, "Sprint not found in this project");
    }
    normalizedSprint = sprintDoc._id;
  }

  const toObjectIdArray = (arr) =>
    Array.isArray(arr)
      ? Array.from(new Set(arr.filter((id) => mongoose.Types.ObjectId.isValid(id)))).map(
          (id) => new mongoose.Types.ObjectId(id)
        )
      : [];

  let attachments = [];
  try {
    attachments = await uploadAttachmentsToStorage(req.files || [], projectId);
  } catch (error) {
    cleanupRequestFilesSync(req);
    throw error;
  }

  let task;
  try {
    const updatedProject = await Project.findByIdAndUpdate(
      projectId,
      { $inc: { issueSequence: 1 } },
      { returnDocument: "after" }
    );
    const issueNumber = updatedProject?.issueSequence || 1;
    const issueKey = updatedProject?.key
      ? `${updatedProject.key}-${issueNumber}`
      : undefined;

    const watcherSet = new Set([String(req.user._id)]);
    if (normalizedAssignedTo) {
      watcherSet.add(normalizedAssignedTo.toString());
    }

    const normalizedLabels = parseLabelsInput(labels) || [];

    task = await Task.create({
      title,
      description,
      project: new mongoose.Types.ObjectId(projectId),
      issueNumber,
      issueKey,
      issueType: issueType || IssueTypeEnum.TASK,
      priority: priority || IssuePriorityEnum.MEDIUM,
      assignedTo: normalizedAssignedTo,
      assignedBy: new mongoose.Types.ObjectId(req.user._id),
      reporter: new mongoose.Types.ObjectId(req.user._id),
      epic: normalizedEpic,
      sprint: normalizedSprint,
      components: toObjectIdArray(components),
      fixVersions: toObjectIdArray(fixVersions),
      affectedVersions: toObjectIdArray(affectedVersions),
      rank: issueNumber * 1000,
      storyPoints:
        storyPoints !== undefined && storyPoints !== null && storyPoints !== ""
          ? Number(storyPoints)
          : null,
      originalEstimateMinutes:
        originalEstimateMinutes !== undefined &&
        originalEstimateMinutes !== null &&
        originalEstimateMinutes !== ""
          ? Number(originalEstimateMinutes)
          : null,
      remainingEstimateMinutes:
        remainingEstimateMinutes !== undefined &&
        remainingEstimateMinutes !== null &&
        remainingEstimateMinutes !== ""
          ? Number(remainingEstimateMinutes)
          : null,
      labels: normalizedLabels,
      watchers: Array.from(watcherSet).map(
        (id) => new mongoose.Types.ObjectId(id)
      ),
      startDate: startDate ? new Date(startDate) : null,
      dueDate: dueDate ? new Date(dueDate) : null,
      resolvedAt: doneStatuses.has(resolvedStatus) ? new Date() : null,
      environment,
      status: resolvedStatus,
      attachments,
    });
  } catch (error) {
    cleanupRequestFilesSync(req);
    if (attachments.length > 0 && isObjectStorageEnabled()) {
      await deleteFilesFromDisk(attachments).catch(() => {});
    }
    throw error;
  }

  await IssueActivity.create({
    task: task._id,
    project: new mongoose.Types.ObjectId(projectId),
    actor: new mongoose.Types.ObjectId(req.user._id),
    action: "created",
    changes: [],
  });

  if (normalizedAssignedTo) {
    dispatchNotifications({
      recipients: [normalizedAssignedTo],
      actorId: req.user._id,
      projectId,
      taskId: task._id,
      issueKey: task.issueKey || "",
      type: NotificationTypeEnum.ASSIGNED,
      title: `Assigned to ${task.issueKey || task.title}`,
      body: task.title,
      link: `/projects/${projectId}/issues/${task.issueKey || task._id}`,
      sendEmailAlert: true,
    });
  }

  return res
    .status(201)
    .json(new ApiResponse(201, task, "Task created successfully"));
});

const getTaskById = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const taskObjectId = new mongoose.Types.ObjectId(taskId);
  const projectObjectId = new mongoose.Types.ObjectId(projectId);

  const [tasks, rawLinks, commentCount] = await Promise.all([
    Task.aggregate([
      {
        $match: {
          _id: taskObjectId,
          project: projectObjectId,
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "assignedTo",
          foreignField: "_id",
          as: "assignedTo",
          pipeline: [
            {
              $project: {
                _id: 1,
                username: 1,
                fullName: 1,
                email: 1,
                avatar: 1,
              },
            },
          ],
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "assignedBy",
          foreignField: "_id",
          as: "assignedBy",
          pipeline: [
            {
              $project: {
                _id: 1,
                username: 1,
                fullName: 1,
                email: 1,
                avatar: 1,
              },
            },
          ],
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "reporter",
          foreignField: "_id",
          as: "reporter",
          pipeline: [
            {
              $project: {
                _id: 1,
                username: 1,
                fullName: 1,
                email: 1,
                avatar: 1,
              },
            },
          ],
        },
      },
      {
        $lookup: {
          from: "tasks",
          localField: "epic",
          foreignField: "_id",
          as: "epic",
          pipeline: [
            {
              $project: {
                _id: 1,
                title: 1,
                issueKey: 1,
                issueType: 1,
              },
            },
          ],
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "watchers",
          foreignField: "_id",
          as: "watchers",
          pipeline: [
            {
              $project: {
                _id: 1,
                username: 1,
                fullName: 1,
                avatar: 1,
              },
            },
          ],
        },
      },
      {
        $lookup: {
          from: "subtasks",
          localField: "_id",
          foreignField: "task",
          as: "subtasks",
          pipeline: [
            {
              $lookup: {
                from: "users",
                localField: "createdBy",
                foreignField: "_id",
                as: "createdBy",
                pipeline: [
                  {
                    $project: {
                      _id: 1,
                      username: 1,
                      fullName: 1,
                      avatar: 1,
                    },
                  },
                ],
              },
            },
            {
              $sort: { createdAt: 1 },
            },
            {
              $limit: 200,
            },
            {
              $addFields: {
                createdBy: { $arrayElemAt: ["$createdBy", 0] },
              },
            },
          ],
        },
      },
      {
        $addFields: {
          assignedTo: { $arrayElemAt: ["$assignedTo", 0] },
          assignedBy: { $arrayElemAt: ["$assignedBy", 0] },
          reporter: { $arrayElemAt: ["$reporter", 0] },
          epic: { $arrayElemAt: ["$epic", 0] },
        },
      },
    ]),
    IssueLink.find({
      project: projectObjectId,
      $or: [{ sourceTask: taskObjectId }, { targetTask: taskObjectId }],
    })
      .populate("sourceTask", "title issueKey issueType status priority")
      .populate("targetTask", "title issueKey issueType status priority")
      .lean(),
    IssueComment.countDocuments({ task: taskObjectId }),
  ]);

  if (!tasks || tasks.length === 0) {
    throw new ApiError(404, "Task not found");
  }

  const taskData = tasks[0];
  const links = (rawLinks || []).map((link) => {
    const isOutbound = String(link.sourceTask?._id || link.sourceTask) === taskId;
    let displayType = link.linkType;
    if (!isOutbound) {
      if (link.linkType === IssueLinkTypeEnum.BLOCKS) {
        displayType = IssueLinkTypeEnum.IS_BLOCKED_BY;
      } else if (link.linkType === IssueLinkTypeEnum.DUPLICATES) {
        displayType = IssueLinkTypeEnum.IS_DUPLICATED_BY;
      }
    }
    return {
      _id: link._id,
      linkType: displayType,
      direction: isOutbound ? "outbound" : "inbound",
      issue: isOutbound ? link.targetTask : link.sourceTask,
    };
  });

  taskData.links = links;
  taskData.commentCount = commentCount || 0;

  return res
    .status(200)
    .json(new ApiResponse(200, taskData, "Task fetched successfully"));
});

const updateTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  const {
    title,
    description,
    status,
    assignedTo,
    issueType,
    priority,
    epic,
    rank,
    storyPoints,
    originalEstimateMinutes,
    remainingEstimateMinutes,
    labels,
    startDate,
    dueDate,
    environment,
    sprint,
    components,
    fixVersions,
    affectedVersions,
  } = req.body;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    cleanupRequestFilesSync(req);
    throw new ApiError(400, "Invalid task ID");
  }

  const [project, existingTask] = await Promise.all([
    Project.findById(projectId),
    Task.findOne({
      _id: new mongoose.Types.ObjectId(taskId),
      project: new mongoose.Types.ObjectId(projectId),
    }),
  ]);

  if (!existingTask || !project) {
    cleanupRequestFilesSync(req);
    throw new ApiError(404, "Task not found");
  }

  const { validStatuses, doneStatuses } = getWorkflowMaps(project);
  const beforeSnapshot = {};
  for (const f of TRACKED_DIFF_FIELDS) {
    beforeSnapshot[f] = existingTask[f];
  }

  if (title !== undefined) existingTask.title = title;
  if (description !== undefined) existingTask.description = description;
  if (issueType !== undefined) existingTask.issueType = issueType;
  if (priority !== undefined) existingTask.priority = priority;
  if (rank !== undefined && rank !== "") existingTask.rank = Number(rank);
  if (environment !== undefined) existingTask.environment = environment;

  if (status !== undefined) {
    if (!validStatuses.has(status)) {
      cleanupRequestFilesSync(req);
      throw new ApiError(
        400,
        `Invalid status "${status}" for this project's workflow`
      );
    }
    const wasDone = doneStatuses.has(existingTask.status);
    const willBeDone = doneStatuses.has(status);
    existingTask.status = status;
    if (!wasDone && willBeDone) {
      existingTask.resolvedAt = new Date();
    } else if (wasDone && !willBeDone) {
      existingTask.resolvedAt = null;
    }
  }

  if (assignedTo !== undefined) {
    if (assignedTo === "" || assignedTo === null) {
      existingTask.assignedTo = undefined;
    } else {
      if (!mongoose.Types.ObjectId.isValid(assignedTo)) {
        cleanupRequestFilesSync(req);
        throw new ApiError(400, "Invalid assignee user ID");
      }
      const assigneeMember = await ProjectMember.findOne({
        project: new mongoose.Types.ObjectId(projectId),
        user: new mongoose.Types.ObjectId(assignedTo),
      });
      if (!assigneeMember) {
        cleanupRequestFilesSync(req);
        throw new ApiError(400, "Assignee must be a member of this project");
      }
      existingTask.assignedTo = new mongoose.Types.ObjectId(assignedTo);
    }
  }

  if (epic !== undefined) {
    try {
      existingTask.epic = await validateEpicReference({
        projectId,
        epicId: epic,
        issueType: existingTask.issueType,
        currentTaskId: existingTask._id,
      });
    } catch (error) {
      cleanupRequestFilesSync(req);
      throw error;
    }
  }

  if (storyPoints !== undefined) {
    existingTask.storyPoints =
      storyPoints === null || storyPoints === "" ? null : Number(storyPoints);
  }
  if (originalEstimateMinutes !== undefined) {
    existingTask.originalEstimateMinutes =
      originalEstimateMinutes === null || originalEstimateMinutes === ""
        ? null
        : Number(originalEstimateMinutes);
  }
  if (remainingEstimateMinutes !== undefined) {
    existingTask.remainingEstimateMinutes =
      remainingEstimateMinutes === null || remainingEstimateMinutes === ""
        ? null
        : Number(remainingEstimateMinutes);
  }
  const parsedLabels = labels !== undefined ? parseLabelsInput(labels) : null;
  if (parsedLabels !== null) {
    existingTask.labels = parsedLabels;
  }
  if (startDate !== undefined) {
    existingTask.startDate =
      startDate === null || startDate === "" ? null : new Date(startDate);
  }
  if (dueDate !== undefined) {
    existingTask.dueDate =
      dueDate === null || dueDate === "" ? null : new Date(dueDate);
  }
  if (sprint !== undefined) {
    if (sprint === null || sprint === "") {
      existingTask.sprint = null;
    } else {
      if (!mongoose.Types.ObjectId.isValid(sprint)) {
        cleanupRequestFilesSync(req);
        throw new ApiError(400, "Invalid sprint ID");
      }
      const sprintDoc = await Sprint.findOne({
        _id: new mongoose.Types.ObjectId(sprint),
        project: new mongoose.Types.ObjectId(projectId),
      }).select("_id");
      if (!sprintDoc) {
        cleanupRequestFilesSync(req);
        throw new ApiError(404, "Sprint not found in this project");
      }
      existingTask.sprint = sprintDoc._id;
    }
  }
  if (Array.isArray(components)) {
    existingTask.components = Array.from(
      new Set(components.filter((id) => mongoose.Types.ObjectId.isValid(id)))
    ).map((id) => new mongoose.Types.ObjectId(id));
  }
  if (Array.isArray(fixVersions)) {
    existingTask.fixVersions = Array.from(
      new Set(fixVersions.filter((id) => mongoose.Types.ObjectId.isValid(id)))
    ).map((id) => new mongoose.Types.ObjectId(id));
  }
  if (Array.isArray(affectedVersions)) {
    existingTask.affectedVersions = Array.from(
      new Set(
        affectedVersions.filter((id) => mongoose.Types.ObjectId.isValid(id))
      )
    ).map((id) => new mongoose.Types.ObjectId(id));
  }

  let newAttachments = [];
  try {
    newAttachments = await uploadAttachmentsToStorage(
      req.files || [],
      projectId
    );
  } catch (error) {
    cleanupRequestFilesSync(req);
    throw error;
  }

  if (newAttachments.length > 0) {
    existingTask.attachments.push(...newAttachments);
  }

  try {
    await existingTask.save();
  } catch (error) {
    cleanupRequestFilesSync(req);
    if (newAttachments.length > 0 && isObjectStorageEnabled()) {
      await deleteFilesFromDisk(newAttachments).catch(() => {});
    }
    throw error;
  }

  const changes = computeFieldDiffs(beforeSnapshot, existingTask);
  if (changes.length > 0) {
    await IssueActivity.create({
      task: existingTask._id,
      project: new mongoose.Types.ObjectId(projectId),
      actor: new mongoose.Types.ObjectId(req.user._id),
      action: "updated",
      changes,
    });

    const issueLabel = existingTask.issueKey || existingTask.title;
    const issueLink = `/projects/${projectId}/issues/${existingTask.issueKey || existingTask._id}`;
    const assignedChange = changes.find((c) => c.field === "assignedTo");
    if (assignedChange && existingTask.assignedTo) {
      dispatchNotifications({
        recipients: [existingTask.assignedTo],
        actorId: req.user._id,
        projectId,
        taskId: existingTask._id,
        issueKey: existingTask.issueKey || "",
        type: NotificationTypeEnum.ASSIGNED,
        title: `Assigned to ${issueLabel}`,
        body: existingTask.title,
        link: issueLink,
        sendEmailAlert: true,
      });
    }
    const statusChange = changes.find((c) => c.field === "status");
    if (statusChange) {
      dispatchNotifications({
        recipients: [
          ...(existingTask.watchers || []),
          existingTask.assignedTo,
          existingTask.reporter,
        ],
        actorId: req.user._id,
        projectId,
        taskId: existingTask._id,
        issueKey: existingTask.issueKey || "",
        type: NotificationTypeEnum.STATUS_CHANGED,
        title: `${issueLabel} moved to ${statusChange.to}`,
        body: existingTask.title,
        link: issueLink,
      });
    }
  }
  if (newAttachments.length > 0) {
    await IssueActivity.create({
      task: existingTask._id,
      project: new mongoose.Types.ObjectId(projectId),
      actor: new mongoose.Types.ObjectId(req.user._id),
      action: "attachment_added",
      changes: newAttachments.map((a) => ({
        field: "attachment",
        from: null,
        to: extractFilenameFromAttachmentUrl(a.url),
      })),
    });
  }

  return res
    .status(200)
    .json(new ApiResponse(200, existingTask, "Task updated successfully"));
});

const reorderTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  const { status, beforeTaskId, afterTaskId } = req.body;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const [project, task] = await Promise.all([
    Project.findById(projectId),
    Task.findOne({
      _id: new mongoose.Types.ObjectId(taskId),
      project: projectObjectId,
    }),
  ]);

  if (!project || !task) {
    throw new ApiError(404, "Task not found");
  }

  const { validStatuses, doneStatuses } = getWorkflowMaps(project);
  const prevStatus = task.status;

  if (status !== undefined) {
    if (!validStatuses.has(status)) {
      throw new ApiError(
        400,
        `Invalid status "${status}" for this project's workflow`
      );
    }
    const wasDone = doneStatuses.has(task.status);
    const willBeDone = doneStatuses.has(status);
    task.status = status;
    if (!wasDone && willBeDone) {
      task.resolvedAt = new Date();
    } else if (wasDone && !willBeDone) {
      task.resolvedAt = null;
    }
  }

  const [beforeTask, afterTask] = await Promise.all([
    beforeTaskId && mongoose.Types.ObjectId.isValid(beforeTaskId)
      ? Task.findOne({
          _id: new mongoose.Types.ObjectId(beforeTaskId),
          project: projectObjectId,
        }).select("rank")
      : null,
    afterTaskId && mongoose.Types.ObjectId.isValid(afterTaskId)
      ? Task.findOne({
          _id: new mongoose.Types.ObjectId(afterTaskId),
          project: projectObjectId,
        }).select("rank")
      : null,
  ]);

  if (beforeTask && afterTask) {
    if (Math.abs(afterTask.rank - beforeTask.rank) < 0.001) {
      const allTasks = await Task.find({ project: projectObjectId })
        .sort({ rank: 1, createdAt: 1, _id: 1 })
        .select("_id");
      const bulkOps = allTasks.map((t, idx) => ({
        updateOne: {
          filter: { _id: t._id },
          update: { $set: { rank: (idx + 1) * 1000 } },
        },
      }));
      if (bulkOps.length > 0) {
        await Task.bulkWrite(bulkOps);
      }
      const [freshBefore, freshAfter] = await Promise.all([
        Task.findById(beforeTask._id).select("rank").lean(),
        Task.findById(afterTask._id).select("rank").lean(),
      ]);
      task.rank = ((freshBefore?.rank || 1000) + (freshAfter?.rank || 2000)) / 2;
    } else {
      task.rank = (beforeTask.rank + afterTask.rank) / 2;
    }
  } else if (beforeTask) {
    task.rank = beforeTask.rank + 1000;
  } else if (afterTask) {
    task.rank = afterTask.rank - 1000;
  }

  await task.save();

  if (status !== undefined && status !== prevStatus) {
    await IssueActivity.create({
      task: task._id,
      project: projectObjectId,
      actor: new mongoose.Types.ObjectId(req.user._id),
      action: "updated",
      changes: [{ field: "status", from: prevStatus, to: status }],
    });
    dispatchNotifications({
      recipients: [...(task.watchers || []), task.assignedTo, task.reporter],
      actorId: req.user._id,
      projectId,
      taskId: task._id,
      issueKey: task.issueKey || "",
      type: NotificationTypeEnum.STATUS_CHANGED,
      title: `${task.issueKey || task.title} moved to ${status}`,
      body: task.title,
      link: `/projects/${projectId}/issues/${task.issueKey || task._id}`,
    });
  }

  return res
    .status(200)
    .json(new ApiResponse(200, task, "Task reordered successfully"));
});

const deleteTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const taskObjectId = new mongoose.Types.ObjectId(taskId);
  const task = await Task.findOneAndDelete({
    _id: taskObjectId,
    project: new mongoose.Types.ObjectId(projectId),
  });

  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  await Promise.all([
    SubTask.deleteMany({ task: task._id }),
    IssueComment.deleteMany({ task: task._id }),
    IssueActivity.deleteMany({ task: task._id }),
    IssueLink.deleteMany({
      $or: [{ sourceTask: task._id }, { targetTask: task._id }],
    }),
    Worklog.deleteMany({ task: task._id }),
    Notification.deleteMany({ task: task._id }),
    deleteFilesFromDisk(
      (task.attachments || []).map((att) => (att.key ? att : att.url))
    ),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, task, "Task deleted successfully"));
});

const deleteTaskAttachment = asyncHandler(async (req, res) => {
  const { projectId, taskId, filename } = req.params;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  if (
    !filename ||
    !/^[a-zA-Z0-9._-]+$/.test(filename) ||
    path.basename(filename) !== filename ||
    filename.includes("..")
  ) {
    throw new ApiError(400, "Invalid attachment filename");
  }

  const task = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  });

  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  const idx = (task.attachments || []).findIndex(
    (att) => extractFilenameFromAttachmentUrl(att.url) === filename
  );
  if (idx === -1) {
    throw new ApiError(404, "Attachment not found");
  }

  const [removed] = task.attachments.splice(idx, 1);
  await task.save();
  await Promise.all([
    deleteFilesFromDisk([removed.key ? removed : removed.url]),
    IssueActivity.create({
      task: task._id,
      project: new mongoose.Types.ObjectId(projectId),
      actor: new mongoose.Types.ObjectId(req.user._id),
      action: "attachment_removed",
      changes: [{ field: "attachment", from: filename, to: null }],
    }),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, task, "Attachment deleted successfully"));
});

const watchTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }
  const task = await Task.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(taskId),
      project: new mongoose.Types.ObjectId(projectId),
    },
    { $addToSet: { watchers: new mongoose.Types.ObjectId(req.user._id) } },
    { returnDocument: "after" }
  ).populate("watchers", "username fullName avatar");

  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, task, "Watching issue"));
});

const unwatchTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }
  const task = await Task.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(taskId),
      project: new mongoose.Types.ObjectId(projectId),
    },
    { $pull: { watchers: new mongoose.Types.ObjectId(req.user._id) } },
    { returnDocument: "after" }
  ).populate("watchers", "username fullName avatar");

  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, task, "Unwatched issue"));
});

const getTaskComments = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const task = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  }).select("_id");
  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  const { page, limit, skip } = parsePagination(req.query);
  const [total, comments] = await Promise.all([
    IssueComment.countDocuments({ task: task._id }),
    IssueComment.find({ task: task._id })
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .populate("author", "username fullName avatar")
      .populate("mentions", "username fullName avatar")
      .lean(),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        comments,
        "Comments fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const createTaskComment = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  const { body } = req.body;
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const task = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  }).select("_id title issueKey watchers assignedTo reporter");
  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  const mentions = await resolveMentions(projectId, body);
  const comment = await IssueComment.create({
    task: task._id,
    project: new mongoose.Types.ObjectId(projectId),
    author: new mongoose.Types.ObjectId(req.user._id),
    body,
    mentions,
  });

  await IssueActivity.create({
    task: task._id,
    project: new mongoose.Types.ObjectId(projectId),
    actor: new mongoose.Types.ObjectId(req.user._id),
    action: "commented",
    changes: [{ field: "comment", from: null, to: comment._id.toString() }],
  });

  const issueLabel = task.issueKey || task.title;
  const issueLink = `/projects/${projectId}/issues/${task.issueKey || task._id}`;
  const mentionSet = new Set(mentions.map((id) => id.toString()));

  if (mentions.length > 0) {
    dispatchNotifications({
      recipients: mentions,
      actorId: req.user._id,
      projectId,
      taskId: task._id,
      issueKey: task.issueKey || "",
      type: NotificationTypeEnum.MENTIONED,
      title: `Mentioned in ${issueLabel}`,
      body: String(body).slice(0, 200),
      link: issueLink,
      sendEmailAlert: true,
    });
  }

  const watcherRecipients = [
    ...(task.watchers || []),
    task.assignedTo,
    task.reporter,
  ].filter((id) => id && !mentionSet.has(id.toString()));

  if (watcherRecipients.length > 0) {
    dispatchNotifications({
      recipients: watcherRecipients,
      actorId: req.user._id,
      projectId,
      taskId: task._id,
      issueKey: task.issueKey || "",
      type: NotificationTypeEnum.COMMENTED,
      title: `New comment on ${issueLabel}`,
      body: String(body).slice(0, 200),
      link: issueLink,
    });
  }

  const populated = await IssueComment.findById(comment._id)
    .populate("author", "username fullName avatar")
    .populate("mentions", "username fullName avatar");

  return res
    .status(201)
    .json(new ApiResponse(201, populated, "Comment added successfully"));
});

const updateTaskComment = asyncHandler(async (req, res) => {
  const { projectId, taskId, commentId } = req.params;
  const { body } = req.body;
  if (
    !mongoose.Types.ObjectId.isValid(taskId) ||
    !mongoose.Types.ObjectId.isValid(commentId)
  ) {
    throw new ApiError(400, "Invalid task or comment ID");
  }

  const comment = await IssueComment.findOne({
    _id: new mongoose.Types.ObjectId(commentId),
    task: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  });
  if (!comment) {
    throw new ApiError(404, "Comment not found");
  }

  if (comment.author.toString() !== req.user._id.toString()) {
    throw new ApiError(403, "You can only edit your own comments");
  }

  comment.body = body;
  comment.mentions = await resolveMentions(projectId, body);
  comment.editedAt = new Date();
  await comment.save();

  const populated = await IssueComment.findById(comment._id)
    .populate("author", "username fullName avatar")
    .populate("mentions", "username fullName avatar");

  return res
    .status(200)
    .json(new ApiResponse(200, populated, "Comment updated successfully"));
});

const deleteTaskComment = asyncHandler(async (req, res) => {
  const { projectId, taskId, commentId } = req.params;
  if (
    !mongoose.Types.ObjectId.isValid(taskId) ||
    !mongoose.Types.ObjectId.isValid(commentId)
  ) {
    throw new ApiError(400, "Invalid task or comment ID");
  }

  const comment = await IssueComment.findOne({
    _id: new mongoose.Types.ObjectId(commentId),
    task: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  });
  if (!comment) {
    throw new ApiError(404, "Comment not found");
  }

  const isPrivileged =
    req.user.role === UserRolesEnum.ADMIN ||
    req.user.role === UserRolesEnum.PROJECT_ADMIN;
  if (comment.author.toString() !== req.user._id.toString() && !isPrivileged) {
    throw new ApiError(403, "You do not have permission to delete this comment");
  }

  await IssueComment.findByIdAndDelete(comment._id);

  return res
    .status(200)
    .json(new ApiResponse(200, comment, "Comment deleted successfully"));
});

const getTaskActivity = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const task = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  }).select("_id");
  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  const { page, limit, skip } = parsePagination(req.query);
  const [total, activities] = await Promise.all([
    IssueActivity.countDocuments({ task: task._id }),
    IssueActivity.find({ task: task._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("actor", "username fullName avatar")
      .lean(),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        activities,
        "Issue activity fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const createIssueLink = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  const { targetTaskId, linkType } = req.body;

  if (
    !mongoose.Types.ObjectId.isValid(taskId) ||
    !mongoose.Types.ObjectId.isValid(targetTaskId)
  ) {
    throw new ApiError(400, "Invalid task ID");
  }

  if (taskId === targetTaskId) {
    throw new ApiError(400, "An issue cannot be linked to itself");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const [sourceTask, targetTask] = await Promise.all([
    Task.findOne({ _id: taskId, project: projectObjectId }).select("_id issueKey"),
    Task.findOne({ _id: targetTaskId, project: projectObjectId }).select(
      "_id issueKey"
    ),
  ]);

  if (!sourceTask || !targetTask) {
    throw new ApiError(404, "Source or target issue not found in this project");
  }

  let canonicalSource = sourceTask._id;
  let canonicalTarget = targetTask._id;
  let canonicalType = linkType;

  if (linkType === IssueLinkTypeEnum.IS_BLOCKED_BY) {
    canonicalSource = targetTask._id;
    canonicalTarget = sourceTask._id;
    canonicalType = IssueLinkTypeEnum.BLOCKS;
  } else if (linkType === IssueLinkTypeEnum.IS_DUPLICATED_BY) {
    canonicalSource = targetTask._id;
    canonicalTarget = sourceTask._id;
    canonicalType = IssueLinkTypeEnum.DUPLICATES;
  } else if (linkType === IssueLinkTypeEnum.RELATES_TO) {
    const reverseExists = await IssueLink.findOne({
      sourceTask: targetTask._id,
      targetTask: sourceTask._id,
      linkType: IssueLinkTypeEnum.RELATES_TO,
    });
    if (reverseExists) {
      throw new ApiError(409, "This issue link already exists");
    }
  }

  let link;
  try {
    link = await IssueLink.create({
      project: projectObjectId,
      sourceTask: canonicalSource,
      targetTask: canonicalTarget,
      linkType: canonicalType,
      createdBy: new mongoose.Types.ObjectId(req.user._id),
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "This issue link already exists");
    }
    throw error;
  }

  await IssueActivity.create({
    task: sourceTask._id,
    project: projectObjectId,
    actor: new mongoose.Types.ObjectId(req.user._id),
    action: "linked",
    changes: [
      {
        field: "link",
        from: null,
        to: `${linkType}:${targetTask.issueKey || targetTaskId}`,
      },
    ],
  });

  return res
    .status(201)
    .json(new ApiResponse(201, link, "Issue link created successfully"));
});

const deleteIssueLink = asyncHandler(async (req, res) => {
  const { projectId, taskId, linkId } = req.params;
  if (
    !mongoose.Types.ObjectId.isValid(taskId) ||
    !mongoose.Types.ObjectId.isValid(linkId)
  ) {
    throw new ApiError(400, "Invalid task or link ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const taskObjectId = new mongoose.Types.ObjectId(taskId);

  const link = await IssueLink.findOneAndDelete({
    _id: new mongoose.Types.ObjectId(linkId),
    project: projectObjectId,
    $or: [{ sourceTask: taskObjectId }, { targetTask: taskObjectId }],
  });

  if (!link) {
    throw new ApiError(404, "Issue link not found");
  }

  await IssueActivity.create({
    task: taskObjectId,
    project: projectObjectId,
    actor: new mongoose.Types.ObjectId(req.user._id),
    action: "unlinked",
    changes: [{ field: "link", from: link.linkType, to: null }],
  });

  return res
    .status(200)
    .json(new ApiResponse(200, link, "Issue link deleted successfully"));
});

const getTaskAttachment = asyncHandler(async (req, res) => {
  const { projectId, filename } = req.params;

  if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
    throw new ApiError(400, "Invalid or missing project ID");
  }

  if (
    !filename ||
    !/^[a-zA-Z0-9._-]+$/.test(filename) ||
    path.basename(filename) !== filename ||
    filename.includes("..")
  ) {
    throw new ApiError(400, "Invalid attachment filename");
  }

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const membership = await ProjectMember.findOne({
    project: projectObjectId,
    user: new mongoose.Types.ObjectId(req.user._id),
  });

  if (!membership) {
    throw new ApiError(
      403,
      "You do not have permission to access this project's attachments"
    );
  }

  const tasks = await Task.find({
    project: projectObjectId,
    "attachments.0": { $exists: true },
  })
    .select("attachments")
    .lean();

  let matchedAttachment = null;
  for (const task of tasks) {
    for (const att of task.attachments || []) {
      if (extractFilenameFromAttachmentUrl(att.url) === filename) {
        matchedAttachment = att;
        break;
      }
    }
    if (matchedAttachment) {
      break;
    }
  }

  if (!matchedAttachment) {
    throw new ApiError(404, "Attachment not found");
  }

  const contentType = matchedAttachment.mimetype || "application/octet-stream";

  if (isObjectStorageEnabled()) {
    const key = matchedAttachment.key || `tasks/${projectId}/${filename}`;
    const signedUrl = await getSignedAttachmentDownloadUrl({
      key,
      filename,
      mimetype: contentType,
    });
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.redirect(302, signedUrl);
  }

  const uploadDir = getUploadDir();
  const filePath = path.resolve(uploadDir, filename);
  if (!filePath.startsWith(uploadDir + path.sep) || !fs.existsSync(filePath)) {
    throw new ApiError(404, "Attachment file not found");
  }

  const isInline =
    contentType.startsWith("image/") || contentType === "application/pdf";
  const disposition = isInline ? "inline" : "attachment";

  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `${disposition}; filename="${filename}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");

  return res.sendFile(filePath);
});

const createSubTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  const { title } = req.body;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const task = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  });

  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  const subTask = await SubTask.create({
    title,
    task: task._id,
    createdBy: new mongoose.Types.ObjectId(req.user._id),
  });

  return res
    .status(201)
    .json(new ApiResponse(201, subTask, "Subtask created successfully"));
});

const updateSubTask = asyncHandler(async (req, res) => {
  const { projectId, subTaskId } = req.params;
  const { title, isCompleted } = req.body;

  if (!mongoose.Types.ObjectId.isValid(subTaskId)) {
    throw new ApiError(400, "Invalid subtask ID");
  }

  const subTask = await SubTask.findById(subTaskId).populate("task", "project");
  if (!subTask || !subTask.task || subTask.task.project.toString() !== projectId) {
    throw new ApiError(404, "Subtask not found in this project");
  }

  if (title !== undefined) {
    subTask.title = title;
  }

  if (isCompleted !== undefined) {
    subTask.isCompleted = isCompleted;
  }

  await subTask.save();

  return res
    .status(200)
    .json(new ApiResponse(200, subTask, "Subtask updated successfully"));
});

const deleteSubTask = asyncHandler(async (req, res) => {
  const { projectId, subTaskId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(subTaskId)) {
    throw new ApiError(400, "Invalid subtask ID");
  }

  const subTask = await SubTask.findById(subTaskId).populate("task", "project");
  if (!subTask || !subTask.task || subTask.task.project.toString() !== projectId) {
    throw new ApiError(404, "Subtask not found in this project");
  }

  await SubTask.findByIdAndDelete(subTaskId);

  return res
    .status(200)
    .json(new ApiResponse(200, subTask, "Subtask deleted successfully"));
});

const getTaskWorklogs = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const task = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  }).select("_id");
  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  const worklogs = await Worklog.find({ task: task._id })
    .sort({ startedAt: -1, createdAt: -1 })
    .populate("author", "username fullName avatar")
    .lean();

  return res
    .status(200)
    .json(new ApiResponse(200, worklogs, "Worklogs fetched successfully"));
});

const createTaskWorklog = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  const { timeSpentMinutes, startedAt, description, remainingEstimateMinutes } =
    req.body;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const task = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: projectObjectId,
  });
  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  const minutes = Number(timeSpentMinutes);
  const worklog = await Worklog.create({
    task: task._id,
    project: projectObjectId,
    author: new mongoose.Types.ObjectId(req.user._id),
    timeSpentMinutes: minutes,
    startedAt: startedAt ? new Date(startedAt) : new Date(),
    description: typeof description === "string" ? description.trim() : "",
  });

  task.timeSpentMinutes = (task.timeSpentMinutes || 0) + minutes;
  if (
    remainingEstimateMinutes !== undefined &&
    remainingEstimateMinutes !== null &&
    remainingEstimateMinutes !== ""
  ) {
    task.remainingEstimateMinutes = Number(remainingEstimateMinutes);
  } else if (typeof task.remainingEstimateMinutes === "number") {
    task.remainingEstimateMinutes = Math.max(
      0,
      task.remainingEstimateMinutes - minutes
    );
  }
  await task.save();

  await IssueActivity.create({
    task: task._id,
    project: projectObjectId,
    actor: new mongoose.Types.ObjectId(req.user._id),
    action: "worklog_added",
    changes: [{ field: "timeSpentMinutes", from: null, to: minutes }],
  });

  const populated = await Worklog.findById(worklog._id).populate(
    "author",
    "username fullName avatar"
  );

  return res
    .status(201)
    .json(new ApiResponse(201, populated, "Worklog logged successfully"));
});

const deleteTaskWorklog = asyncHandler(async (req, res) => {
  const { projectId, taskId, worklogId } = req.params;
  if (
    !mongoose.Types.ObjectId.isValid(taskId) ||
    !mongoose.Types.ObjectId.isValid(worklogId)
  ) {
    throw new ApiError(400, "Invalid task or worklog ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const taskObjectId = new mongoose.Types.ObjectId(taskId);

  const [task, worklog] = await Promise.all([
    Task.findOne({ _id: taskObjectId, project: projectObjectId }),
    Worklog.findOne({
      _id: new mongoose.Types.ObjectId(worklogId),
      task: taskObjectId,
      project: projectObjectId,
    }),
  ]);

  if (!task || !worklog) {
    throw new ApiError(404, "Worklog not found");
  }

  const isPrivileged =
    req.user.role === UserRolesEnum.ADMIN ||
    req.user.role === UserRolesEnum.PROJECT_ADMIN;
  if (worklog.author.toString() !== req.user._id.toString() && !isPrivileged) {
    throw new ApiError(403, "You do not have permission to delete this worklog");
  }

  await Worklog.findByIdAndDelete(worklog._id);
  task.timeSpentMinutes = Math.max(
    0,
    (task.timeSpentMinutes || 0) - worklog.timeSpentMinutes
  );
  await task.save();

  await IssueActivity.create({
    task: task._id,
    project: projectObjectId,
    actor: new mongoose.Types.ObjectId(req.user._id),
    action: "worklog_deleted",
    changes: [
      { field: "timeSpentMinutes", from: worklog.timeSpentMinutes, to: null },
    ],
  });

  return res
    .status(200)
    .json(new ApiResponse(200, worklog, "Worklog deleted successfully"));
});

const bulkTasks = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const { taskIds, action, updates = {} } = req.body;

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const objectIds = Array.from(new Set(taskIds)).map(
    (id) => new mongoose.Types.ObjectId(id)
  );
  const tasks = await Task.find({
    _id: { $in: objectIds },
    project: projectObjectId,
  });

  if (tasks.length !== objectIds.length) {
    throw new ApiError(404, "One or more tasks were not found in this project");
  }

  if (action === "delete") {
    const isPrivileged =
      req.user.role === UserRolesEnum.ADMIN ||
      req.user.role === UserRolesEnum.PROJECT_ADMIN;
    if (!isPrivileged) {
      throw new ApiError(
        403,
        "Only project admins or admins can bulk delete issues"
      );
    }

    const attachmentRefs = tasks.flatMap((t) =>
      (t.attachments || []).map((a) => (a.key ? a : a.url))
    );
    await Promise.all([
      Task.deleteMany({ _id: { $in: objectIds }, project: projectObjectId }),
      SubTask.deleteMany({ task: { $in: objectIds } }),
      IssueComment.deleteMany({ task: { $in: objectIds } }),
      IssueActivity.deleteMany({ task: { $in: objectIds } }),
      IssueLink.deleteMany({
        $or: [
          { sourceTask: { $in: objectIds } },
          { targetTask: { $in: objectIds } },
        ],
      }),
      Worklog.deleteMany({ task: { $in: objectIds } }),
      Notification.deleteMany({ task: { $in: objectIds } }),
      deleteFilesFromDisk(attachmentRefs),
    ]);

    return res.status(200).json(
      new ApiResponse(
        200,
        { deletedCount: tasks.length },
        "Tasks deleted successfully"
      )
    );
  }

  const { validStatuses, doneStatuses } = getWorkflowMaps(project);
  const setFields = {};

  if (updates.status !== undefined) {
    if (!validStatuses.has(updates.status)) {
      throw new ApiError(
        400,
        `Invalid status "${updates.status}" for this project's workflow`
      );
    }
    setFields.status = updates.status;
    setFields.resolvedAt = doneStatuses.has(updates.status) ? new Date() : null;
  }

  if (updates.assignedTo !== undefined) {
    if (updates.assignedTo === "" || updates.assignedTo === null) {
      setFields.assignedTo = undefined;
    } else {
      if (!mongoose.Types.ObjectId.isValid(updates.assignedTo)) {
        throw new ApiError(400, "Invalid assignee user ID");
      }
      const member = await ProjectMember.findOne({
        project: projectObjectId,
        user: new mongoose.Types.ObjectId(updates.assignedTo),
      });
      if (!member) {
        throw new ApiError(400, "Assignee must be a member of this project");
      }
      setFields.assignedTo = member.user;
    }
  }

  if (updates.sprint !== undefined) {
    if (updates.sprint === "" || updates.sprint === null) {
      setFields.sprint = null;
    } else {
      if (!mongoose.Types.ObjectId.isValid(updates.sprint)) {
        throw new ApiError(400, "Invalid sprint ID");
      }
      const sprintDoc = await Sprint.findOne({
        _id: new mongoose.Types.ObjectId(updates.sprint),
        project: projectObjectId,
      }).select("_id");
      if (!sprintDoc) {
        throw new ApiError(404, "Sprint not found in this project");
      }
      setFields.sprint = sprintDoc._id;
    }
  }

  const updateOp = {};
  if (Object.keys(setFields).length > 0) {
    const unsetFields = {};
    if ("assignedTo" in setFields && setFields.assignedTo === undefined) {
      delete setFields.assignedTo;
      unsetFields.assignedTo = "";
    }
    if (Object.keys(setFields).length > 0) updateOp.$set = setFields;
    if (Object.keys(unsetFields).length > 0) updateOp.$unset = unsetFields;
  }

  if (typeof updates.addLabel === "string" && updates.addLabel.trim()) {
    updateOp.$addToSet = { labels: updates.addLabel.trim() };
  }
  if (typeof updates.removeLabel === "string" && updates.removeLabel.trim()) {
    updateOp.$pull = { labels: updates.removeLabel.trim() };
  }

  if (Object.keys(updateOp).length === 0) {
    throw new ApiError(400, "No valid bulk updates provided");
  }

  await Task.updateMany(
    { _id: { $in: objectIds }, project: projectObjectId },
    updateOp
  );

  const activityChanges = Object.entries(updates).map(([field, to]) => ({
    field,
    from: null,
    to,
  }));
  await IssueActivity.insertMany(
    tasks.map((t) => ({
      task: t._id,
      project: projectObjectId,
      actor: new mongoose.Types.ObjectId(req.user._id),
      action: "updated",
      changes: activityChanges,
    }))
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { modifiedCount: tasks.length },
      "Tasks updated successfully"
    )
  );
});

export {
  getTasks,
  createTask,
  getTaskById,
  updateTask,
  reorderTask,
  deleteTask,
  deleteTaskAttachment,
  watchTask,
  unwatchTask,
  getTaskComments,
  createTaskComment,
  updateTaskComment,
  deleteTaskComment,
  getTaskActivity,
  createIssueLink,
  deleteIssueLink,
  getTaskWorklogs,
  createTaskWorklog,
  deleteTaskWorklog,
  bulkTasks,
  getTaskAttachment,
  createSubTask,
  updateSubTask,
  deleteSubTask,
};
