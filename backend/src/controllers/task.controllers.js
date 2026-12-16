import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { Project } from "../models/project.models.js";
import { ProjectMember } from "../models/projectmember.models.js";
import { Task } from "../models/task.models.js";
import { SubTask } from "../models/subtask.models.js";
import { ApiError } from "../utils/api-error.js";
import {
  ApiResponse,
  buildPagination,
  parsePagination,
} from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import { UserRolesEnum } from "../utils/constants.js";
import {
  cleanupRequestFilesSync,
  deleteFilesFromDisk,
  extractFilenameFromAttachmentUrl,
  getUploadDir,
} from "../utils/storage.js";

const buildAttachmentsFromFiles = (req, projectId) => {
  const files = req.files || [];
  return files.map((file) => ({
    url: `/api/v1/tasks/${projectId}/attachments/${encodeURIComponent(file.filename)}`,
    mimetype: file.mimetype,
    size: file.size,
  }));
};

const getTasks = asyncHandler(async (req, res) => {
  const { projectId } = req.params;

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const { page, limit, skip } = parsePagination(req.query);
  const projectObjectId = new mongoose.Types.ObjectId(projectId);

  const [total, tasks] = await Promise.all([
    Task.countDocuments({ project: projectObjectId }),
    Task.find({
      project: projectObjectId,
    })
      .populate("assignedTo", "avatar username fullName email")
      .populate("assignedBy", "avatar username fullName email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        tasks,
        "Tasks fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const createTask = asyncHandler(async (req, res) => {
  const { title, description, assignedTo, status } = req.body;
  const { projectId } = req.params;

  const project = await Project.findById(projectId);
  if (!project) {
    cleanupRequestFilesSync(req);
    throw new ApiError(404, "Project not found");
  }

  const attachments = buildAttachmentsFromFiles(req, projectId);

  let task;
  try {
    task = await Task.create({
      title,
      description,
      project: new mongoose.Types.ObjectId(projectId),
      assignedTo: assignedTo
        ? new mongoose.Types.ObjectId(assignedTo)
        : undefined,
      assignedBy: new mongoose.Types.ObjectId(req.user._id),
      status,
      attachments,
    });
  } catch (error) {
    cleanupRequestFilesSync(req);
    throw error;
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

  const task = await Task.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(taskId),
        project: new mongoose.Types.ObjectId(projectId),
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
      },
    },
  ]);

  if (!task || task.length === 0) {
    throw new ApiError(404, "Task not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, task[0], "Task fetched successfully"));
});

const updateTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;
  const { title, description, status, assignedTo } = req.body;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    cleanupRequestFilesSync(req);
    throw new ApiError(400, "Invalid task ID");
  }

  const existingTask = await Task.findOne({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  });

  if (!existingTask) {
    cleanupRequestFilesSync(req);
    throw new ApiError(404, "Task not found");
  }

  const newAttachments = buildAttachmentsFromFiles(req, projectId);

  if (title !== undefined) existingTask.title = title;
  if (description !== undefined) existingTask.description = description;
  if (status !== undefined) existingTask.status = status;
  if (assignedTo !== undefined) {
    existingTask.assignedTo = assignedTo
      ? new mongoose.Types.ObjectId(assignedTo)
      : undefined;
  }
  if (newAttachments.length > 0) {
    existingTask.attachments.push(...newAttachments);
  }

  try {
    await existingTask.save();
  } catch (error) {
    cleanupRequestFilesSync(req);
    throw error;
  }

  return res
    .status(200)
    .json(new ApiResponse(200, existingTask, "Task updated successfully"));
});

const deleteTask = asyncHandler(async (req, res) => {
  const { projectId, taskId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    throw new ApiError(400, "Invalid task ID");
  }

  const task = await Task.findOneAndDelete({
    _id: new mongoose.Types.ObjectId(taskId),
    project: new mongoose.Types.ObjectId(projectId),
  });

  if (!task) {
    throw new ApiError(404, "Task not found");
  }

  await Promise.all([
    SubTask.deleteMany({ task: task._id }),
    deleteFilesFromDisk((task.attachments || []).map((att) => att.url)),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, task, "Task deleted successfully"));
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
  }).select("attachments");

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

  const uploadDir = getUploadDir();
  const filePath = path.resolve(uploadDir, filename);
  if (!filePath.startsWith(uploadDir + path.sep) || !fs.existsSync(filePath)) {
    throw new ApiError(404, "Attachment file not found");
  }

  const contentType = matchedAttachment.mimetype || "application/octet-stream";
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

  const isPrivileged =
    req.user.role === UserRolesEnum.ADMIN ||
    req.user.role === UserRolesEnum.PROJECT_ADMIN;

  if (title !== undefined) {
    if (!isPrivileged) {
      throw new ApiError(
        403,
        "Members can only update subtask completion status"
      );
    }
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

export {
  getTasks,
  createTask,
  getTaskById,
  updateTask,
  deleteTask,
  getTaskAttachment,
  createSubTask,
  updateSubTask,
  deleteSubTask,
};
