import mongoose from "mongoose";
import { User } from "../models/user.models.js";
import { Project } from "../models/project.models.js";
import { ProjectMember } from "../models/projectmember.models.js";
import { Task } from "../models/task.models.js";
import { SubTask } from "../models/subtask.models.js";
import { ProjectNote } from "../models/note.models.js";
import { ApiError } from "../utils/api-error.js";
import {
  ApiResponse,
  buildPagination,
  parsePagination,
} from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import { AvailableUserRoles, UserRolesEnum } from "../utils/constants.js";
import { deleteFilesFromDisk } from "../utils/storage.js";

const getProjects = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);

  const [total, projects] = await Promise.all([
    ProjectMember.countDocuments({ user: userObjectId }),
    ProjectMember.aggregate([
      {
        $match: {
          user: userObjectId,
        },
      },
      {
        $lookup: {
          from: "projects",
          localField: "project",
          foreignField: "_id",
          as: "project",
          pipeline: [
            {
              $lookup: {
                from: "projectmembers",
                localField: "_id",
                foreignField: "project",
                as: "projectMembers",
              },
            },
            {
              $addFields: {
                members: {
                  $size: "$projectMembers",
                },
              },
            },
            {
              $project: {
                projectMembers: 0,
              },
            },
          ],
        },
      },
      {
        $unwind: "$project",
      },
      {
        $project: {
          _id: 0,
          project: {
            _id: "$project._id",
            name: "$project.name",
            description: "$project.description",
            members: "$project.members",
            createdAt: "$project.createdAt",
            createdBy: "$project.createdBy",
          },
          role: "$role",
        },
      },
      {
        $sort: {
          "project.createdAt": -1,
        },
      },
      {
        $skip: skip,
      },
      {
        $limit: limit,
      },
    ]),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        projects,
        "Projects fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const getProjectById = asyncHandler(async (req, res) => {
  const { projectId } = req.params;

  const project = await Project.findById(projectId).populate(
    "createdBy",
    "username fullName email avatar"
  );

  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, project, "Project fetched successfully"));
});

const createProject = asyncHandler(async (req, res) => {
  const { name, description } = req.body;
  if (typeof name !== "string" || !name.trim()) {
    throw new ApiError(400, "Project name must be a non-empty string");
  }

  const createdBy = new mongoose.Types.ObjectId(req.user._id);

  const existingProject = await Project.findOne({
    name: name.trim(),
    createdBy,
  });
  if (existingProject) {
    throw new ApiError(409, "A project with this name already exists");
  }

  let project;
  try {
    project = await Project.create({
      name,
      description,
      createdBy,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "A project with this name already exists");
    }
    throw error;
  }

  await ProjectMember.create({
    user: createdBy,
    project: new mongoose.Types.ObjectId(project._id),
    role: UserRolesEnum.ADMIN,
  });

  return res
    .status(201)
    .json(new ApiResponse(201, project, "Project created successfully"));
});

const updateProject = asyncHandler(async (req, res) => {
  const { name, description } = req.body;
  const { projectId } = req.params;

  if (name !== undefined && (typeof name !== "string" || !name.trim())) {
    throw new ApiError(400, "Project name must be a non-empty string");
  }

  const existingProject = await Project.findById(projectId);
  if (!existingProject) {
    throw new ApiError(404, "Project not found");
  }

  if (name !== undefined) {
    const duplicateProject = await Project.findOne({
      name: name.trim(),
      createdBy: existingProject.createdBy,
      _id: { $ne: projectId },
    });
    if (duplicateProject) {
      throw new ApiError(409, "A project with this name already exists");
    }
  }

  const updateFields = {};
  if (name !== undefined) updateFields.name = name;
  if (description !== undefined) updateFields.description = description;

  let project;
  try {
    project = await Project.findByIdAndUpdate(projectId, updateFields, {
      new: true,
      runValidators: true,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "A project with this name already exists");
    }
    throw error;
  }

  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, project, "Project updated successfully"));
});

const deleteProject = asyncHandler(async (req, res) => {
  const { projectId } = req.params;

  const project = await Project.findByIdAndDelete(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectTasks = await Task.find({ project: projectId }).select(
    "_id attachments"
  );
  const taskIds = projectTasks.map((t) => t._id);
  const attachmentUrls = projectTasks.flatMap((t) =>
    (t.attachments || []).map((att) => att.url)
  );

  await Promise.all([
    ProjectMember.deleteMany({ project: projectId }),
    SubTask.deleteMany({ task: { $in: taskIds } }),
    Task.deleteMany({ project: projectId }),
    ProjectNote.deleteMany({ project: projectId }),
    deleteFilesFromDisk(attachmentUrls),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, project, "Project deleted successfully"));
});

const addMemberToProject = asyncHandler(async (req, res) => {
  const { email, role } = req.body;
  const { projectId } = req.params;

  if (typeof email !== "string" || !email.trim()) {
    throw new ApiError(400, "Valid email is required");
  }

  if (!AvailableUserRoles.includes(role)) {
    throw new ApiError(400, "Invalid role");
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() });
  if (!user) {
    throw new ApiError(404, "User with this email does not exist");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const userObjectId = new mongoose.Types.ObjectId(user._id);

  const existingMember = await ProjectMember.findOne({
    project: projectObjectId,
    user: userObjectId,
  });

  if (
    existingMember?.role === UserRolesEnum.ADMIN &&
    role !== UserRolesEnum.ADMIN
  ) {
    const adminCount = await ProjectMember.countDocuments({
      project: projectObjectId,
      role: UserRolesEnum.ADMIN,
    });
    if (adminCount <= 1) {
      throw new ApiError(400, "Cannot demote the last remaining project admin");
    }
  }

  const projectMember = await ProjectMember.findOneAndUpdate(
    {
      user: userObjectId,
      project: projectObjectId,
    },
    {
      user: userObjectId,
      project: projectObjectId,
      role,
    },
    {
      new: true,
      upsert: true,
    }
  );

  return res
    .status(201)
    .json(
      new ApiResponse(
        201,
        projectMember,
        "Project member added successfully"
      )
    );
});

const getProjectMembers = asyncHandler(async (req, res) => {
  const { projectId } = req.params;

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectMembers = await ProjectMember.aggregate([
    {
      $match: {
        project: new mongoose.Types.ObjectId(projectId),
      },
    },
    {
      $lookup: {
        from: "users",
        localField: "user",
        foreignField: "_id",
        as: "user",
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
      $addFields: {
        user: {
          $arrayElemAt: ["$user", 0],
        },
      },
    },
    {
      $project: {
        _id: 0,
        project: 1,
        user: 1,
        role: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    },
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        projectMembers,
        "Project members fetched successfully"
      )
    );
});

const updateMemberRole = asyncHandler(async (req, res) => {
  const { projectId, userId } = req.params;
  const { newRole } = req.body;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw new ApiError(400, "Invalid user ID");
  }

  if (!AvailableUserRoles.includes(newRole)) {
    throw new ApiError(400, "Invalid role");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const targetMember = await ProjectMember.findOne({
    project: projectObjectId,
    user: userObjectId,
  });

  if (!targetMember) {
    throw new ApiError(404, "Project member not found");
  }

  if (
    targetMember.role === UserRolesEnum.ADMIN &&
    newRole !== UserRolesEnum.ADMIN
  ) {
    const adminCount = await ProjectMember.countDocuments({
      project: projectObjectId,
      role: UserRolesEnum.ADMIN,
    });
    if (adminCount <= 1) {
      throw new ApiError(400, "Cannot demote the last remaining project admin");
    }
  }

  const projectMember = await ProjectMember.findOneAndUpdate(
    {
      project: projectObjectId,
      user: userObjectId,
    },
    { role: newRole },
    { new: true }
  );

  if (!projectMember) {
    throw new ApiError(404, "Project member not found");
  }

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        projectMember,
        "Project member role updated successfully"
      )
    );
});

const deleteMember = asyncHandler(async (req, res) => {
  const { projectId, userId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw new ApiError(400, "Invalid user ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const targetMember = await ProjectMember.findOne({
    project: projectObjectId,
    user: userObjectId,
  });

  if (!targetMember) {
    throw new ApiError(404, "Project member not found");
  }

  if (targetMember.role === UserRolesEnum.ADMIN) {
    const adminCount = await ProjectMember.countDocuments({
      project: projectObjectId,
      role: UserRolesEnum.ADMIN,
    });
    if (adminCount <= 1) {
      throw new ApiError(400, "Cannot remove the last remaining project admin");
    }
  }

  const projectMember = await ProjectMember.findOneAndDelete({
    project: projectObjectId,
    user: userObjectId,
  });

  if (!projectMember) {
    throw new ApiError(404, "Project member not found");
  }

  await Task.updateMany(
    {
      project: projectObjectId,
      assignedTo: userObjectId,
    },
    {
      $unset: { assignedTo: "" },
    }
  );

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        projectMember,
        "Project member removed successfully"
      )
    );
});

export {
  getProjects,
  getProjectById,
  createProject,
  updateProject,
  deleteProject,
  addMemberToProject,
  getProjectMembers,
  updateMemberRole,
  deleteMember,
};
