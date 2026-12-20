import mongoose from "mongoose";
import { User } from "../models/user.models.js";
import { Project } from "../models/project.models.js";
import { ProjectMember } from "../models/projectmember.models.js";
import { Task } from "../models/task.models.js";
import { SubTask } from "../models/subtask.models.js";
import { ProjectNote } from "../models/note.models.js";
import { IssueComment } from "../models/issue-comment.models.js";
import { IssueActivity } from "../models/issue-activity.models.js";
import { IssueLink } from "../models/issue-link.models.js";
import { Sprint } from "../models/sprint.models.js";
import { Worklog } from "../models/worklog.models.js";
import { Component } from "../models/component.models.js";
import { Version } from "../models/version.models.js";
import { SavedFilter } from "../models/saved-filter.models.js";
import { Notification } from "../models/notification.models.js";
import { ApiError } from "../utils/api-error.js";
import {
  ApiResponse,
  buildPagination,
  parsePagination,
} from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  AvailableComponentDefaultAssignees,
  AvailableProjectTypes,
  AvailableStatusCategories,
  AvailableUserRoles,
  AvailableVersionStatuses,
  ComponentDefaultAssigneeEnum,
  DEFAULT_WORKFLOW_COLUMNS,
  ProjectTypeEnum,
  StatusCategoryEnum,
  UserRolesEnum,
  VersionStatusEnum,
} from "../utils/constants.js";
import { generateUniqueProjectKey } from "../utils/jira-backfill.js";
import { deleteFilesFromDisk } from "../utils/storage.js";

const getProjects = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);

  const [result] = await ProjectMember.aggregate([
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
          key: "$project.key",
          description: "$project.description",
          projectType: "$project.projectType",
          issueSequence: "$project.issueSequence",
          workflowColumns: "$project.workflowColumns",
          labels: "$project.labels",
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
        "project._id": -1,
      },
    },
    {
      $facet: {
        projects: [{ $skip: skip }, { $limit: limit }],
        meta: [{ $count: "total" }],
      },
    },
  ]);

  const projects = result?.projects || [];
  const total = result?.meta?.[0]?.total || 0;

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

  const project = await Project.findById(projectId)
    .populate("createdBy", "username fullName email avatar")
    .lean();

  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, project, "Project fetched successfully"));
});

const createProject = asyncHandler(async (req, res) => {
  const { name, description, key, projectType, labels } = req.body;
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

  let normalizedKey;
  if (typeof key === "string" && key.trim()) {
    normalizedKey = key.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(normalizedKey)) {
      throw new ApiError(
        400,
        "Project key must be 2-10 uppercase alphanumeric characters starting with a letter"
      );
    }
    const existingKey = await Project.findOne({
      key: normalizedKey,
      createdBy,
    });
    if (existingKey) {
      throw new ApiError(409, "A project with this key already exists");
    }
  } else {
    normalizedKey = await generateUniqueProjectKey(name, createdBy);
  }

  const projectPayload = {
    name,
    description,
    key: normalizedKey,
    createdBy,
  };

  if (projectType !== undefined) {
    if (!AvailableProjectTypes.includes(projectType)) {
      throw new ApiError(400, "Invalid project type");
    }
    projectPayload.projectType = projectType;
  } else {
    projectPayload.projectType = ProjectTypeEnum.SCRUM;
  }

  if (Array.isArray(labels)) {
    projectPayload.labels = Array.from(
      new Set(labels.map((l) => String(l).trim()).filter(Boolean))
    ).slice(0, 100);
  }

  let project;
  try {
    project = await Project.create(projectPayload);
  } catch (error) {
    if (error?.code === 11000) {
      if (error?.keyPattern?.key) {
        throw new ApiError(409, "A project with this key already exists");
      }
      throw new ApiError(409, "A project with this name already exists");
    }
    throw error;
  }

  try {
    await ProjectMember.create({
      user: createdBy,
      project: new mongoose.Types.ObjectId(project._id),
      role: UserRolesEnum.ADMIN,
    });
  } catch (error) {
    await Project.findByIdAndDelete(project._id).catch(() => {});
    throw error;
  }

  return res
    .status(201)
    .json(new ApiResponse(201, project, "Project created successfully"));
});

const updateProject = asyncHandler(async (req, res) => {
  const { name, description, projectType, labels } = req.body;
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
  if (projectType !== undefined) {
    if (!AvailableProjectTypes.includes(projectType)) {
      throw new ApiError(400, "Invalid project type");
    }
    updateFields.projectType = projectType;
  }
  if (Array.isArray(labels)) {
    updateFields.labels = Array.from(
      new Set(labels.map((l) => String(l).trim()).filter(Boolean))
    ).slice(0, 100);
  }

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
  const attachmentRefs = projectTasks.flatMap((t) =>
    (t.attachments || []).map((att) => (att.key ? att : att.url))
  );

  await Promise.all([
    ProjectMember.deleteMany({ project: projectId }),
    SubTask.deleteMany({ task: { $in: taskIds } }),
    Task.deleteMany({ project: projectId }),
    ProjectNote.deleteMany({ project: projectId }),
    IssueComment.deleteMany({ project: projectId }),
    IssueActivity.deleteMany({ project: projectId }),
    IssueLink.deleteMany({ project: projectId }),
    Sprint.deleteMany({ project: projectId }),
    Worklog.deleteMany({ project: projectId }),
    Component.deleteMany({ project: projectId }),
    Version.deleteMany({ project: projectId }),
    SavedFilter.deleteMany({ project: projectId }),
    Notification.deleteMany({ project: projectId }),
    deleteFilesFromDisk(attachmentRefs),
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

  if (existingMember) {
    throw new ApiError(
      409,
      "User is already a member of this project. Use the role dropdown to change their role."
    );
  }

  let projectMember;
  try {
    projectMember = await ProjectMember.create({
      user: userObjectId,
      project: projectObjectId,
      role,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(
        409,
        "User is already a member of this project. Use the role dropdown to change their role."
      );
    }
    throw error;
  }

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

  const { page, limit, skip } = parsePagination(req.query);
  const projectObjectId = new mongoose.Types.ObjectId(projectId);

  const [total, projectMembers] = await Promise.all([
    ProjectMember.countDocuments({ project: projectObjectId }),
    ProjectMember.aggregate([
      {
        $match: {
          project: projectObjectId,
        },
      },
      { $sort: { createdAt: 1, _id: 1 } },
      { $skip: skip },
      { $limit: limit },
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
    ]),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        projectMembers,
        "Project members fetched successfully",
        buildPagination(page, limit, total)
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
    { new: true, runValidators: true }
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

const updateProjectWorkflow = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const { workflowColumns, fallbackStatus } = req.body;

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  if (!Array.isArray(workflowColumns) || workflowColumns.length === 0) {
    throw new ApiError(400, "workflowColumns must be a non-empty array");
  }

  const seenIds = new Set();
  const normalizedColumns = workflowColumns.map((col, idx) => {
    const id = String(col.id || "").trim();
    const name = String(col.name || "").trim();
    const category = col.category;
    const wipLimit =
      col.wipLimit === null || col.wipLimit === undefined || col.wipLimit === ""
        ? null
        : Number(col.wipLimit);

    if (!/^[a-z0-9_]{1,40}$/.test(id)) {
      throw new ApiError(400, `Invalid workflow column id: "${id}"`);
    }
    if (seenIds.has(id)) {
      throw new ApiError(400, `Duplicate workflow column id: "${id}"`);
    }
    seenIds.add(id);

    if (!name) {
      throw new ApiError(400, `Column "${id}" must have a non-empty name`);
    }
    if (!AvailableStatusCategories.includes(category)) {
      throw new ApiError(400, `Invalid category "${category}" for column "${id}"`);
    }
    if (wipLimit !== null && (!Number.isInteger(wipLimit) || wipLimit < 1)) {
      throw new ApiError(400, `Invalid wipLimit for column "${id}"`);
    }

    return {
      id,
      name,
      category,
      wipLimit,
      order: idx,
    };
  });

  const existingIds = (project.workflowColumns || []).map((c) => c.id);
  const removedIds = existingIds.filter((id) => !seenIds.has(id));

  if (removedIds.length > 0) {
    const affectedCount = await Task.countDocuments({
      project: project._id,
      status: { $in: removedIds },
    });

    if (affectedCount > 0) {
      if (!fallbackStatus || !seenIds.has(fallbackStatus)) {
        throw new ApiError(
          400,
          "Cannot remove workflow columns with active issues without a valid fallbackStatus"
        );
      }
      const fallbackCol = normalizedColumns.find(
        (c) => c.id === fallbackStatus
      );
      const taskUpdate = { $set: { status: fallbackStatus } };
      if (fallbackCol?.category === StatusCategoryEnum.DONE) {
        taskUpdate.$set.resolvedAt = new Date();
      } else {
        taskUpdate.$set.resolvedAt = null;
      }
      await Task.updateMany(
        { project: project._id, status: { $in: removedIds } },
        taskUpdate
      );
    }
  }

  project.workflowColumns = normalizedColumns;
  await project.save();

  return res
    .status(200)
    .json(
      new ApiResponse(200, project, "Project workflow updated successfully")
    );
});

const updateProjectLabels = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const { labels, removeFromIssues } = req.body;

  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const normalizedLabels = Array.from(
    new Set((labels || []).map((l) => String(l).trim()).filter(Boolean))
  ).slice(0, 100);

  const removedLabels = (project.labels || []).filter(
    (l) => !normalizedLabels.includes(l)
  );

  project.labels = normalizedLabels;
  await project.save();

  if (removeFromIssues && removedLabels.length > 0) {
    await Task.updateMany(
      { project: project._id },
      { $pull: { labels: { $in: removedLabels } } }
    );
  }

  return res
    .status(200)
    .json(new ApiResponse(200, project, "Project labels updated successfully"));
});

const getProjectSummary = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const categoryByStatus = new Map(
    (project.workflowColumns || []).map((col) => [col.id, col.category])
  );

  const [tasks, recentActivity] = await Promise.all([
    Task.find({ project: projectObjectId })
      .select("status priority issueType assignedTo dueDate")
      .populate("assignedTo", "username fullName avatar")
      .lean(),
    IssueActivity.find({ project: projectObjectId })
      .sort({ createdAt: -1 })
      .limit(15)
      .populate("actor", "username fullName avatar")
      .populate("task", "title issueKey issueType")
      .lean(),
  ]);

  const byStatus = {};
  const byCategory = { todo: 0, in_progress: 0, done: 0 };
  const byPriority = { highest: 0, high: 0, medium: 0, low: 0, lowest: 0 };
  const byType = { epic: 0, story: 0, task: 0, bug: 0, subtask: 0 };
  const workloadMap = new Map();
  let unassignedCount = 0;
  let overdueCount = 0;
  const now = Date.now();

  for (const t of tasks) {
    byStatus[t.status] = (byStatus[t.status] || 0) + 1;
    const cat = categoryByStatus.get(t.status) || StatusCategoryEnum.TODO;
    byCategory[cat] = (byCategory[cat] || 0) + 1;

    if (t.priority) {
      byPriority[t.priority] = (byPriority[t.priority] || 0) + 1;
    }
    if (t.issueType) {
      byType[t.issueType] = (byType[t.issueType] || 0) + 1;
    }
    if (!t.assignedTo) {
      unassignedCount += 1;
    } else {
      const uid = t.assignedTo._id.toString();
      if (!workloadMap.has(uid)) {
        workloadMap.set(uid, {
          user: t.assignedTo,
          count: 0,
          doneCount: 0,
        });
      }
      const entry = workloadMap.get(uid);
      entry.count += 1;
      if (cat === StatusCategoryEnum.DONE) {
        entry.doneCount += 1;
      }
    }
    if (
      t.dueDate &&
      new Date(t.dueDate).getTime() < now &&
      cat !== StatusCategoryEnum.DONE
    ) {
      overdueCount += 1;
    }
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        totalIssues: tasks.length,
        byStatus,
        byCategory,
        byPriority,
        byType,
        unassignedCount,
        overdueCount,
        assigneeWorkload: Array.from(workloadMap.values()),
        recentActivity,
      },
      "Project summary fetched successfully"
    )
  );
});

const getProjectActivity = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const project = await Project.findById(projectId);
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const { page, limit, skip } = parsePagination(req.query);
  const projectObjectId = new mongoose.Types.ObjectId(projectId);

  const [total, activities] = await Promise.all([
    IssueActivity.countDocuments({ project: projectObjectId }),
    IssueActivity.find({ project: projectObjectId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("actor", "username fullName avatar")
      .populate("task", "title issueKey issueType")
      .lean(),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        activities,
        "Project activity fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const getComponents = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const project = await Project.findById(projectId).select("_id");
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const [components, counts] = await Promise.all([
    Component.find({ project: projectObjectId })
      .populate("lead", "username fullName avatar")
      .sort({ name: 1 })
      .lean(),
    Task.aggregate([
      { $match: { project: projectObjectId, "components.0": { $exists: true } } },
      { $unwind: "$components" },
      { $group: { _id: "$components", count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));
  const enriched = components.map((c) => ({
    ...c,
    issueCount: countMap.get(c._id.toString()) || 0,
  }));

  return res
    .status(200)
    .json(new ApiResponse(200, enriched, "Components fetched successfully"));
});

const createComponent = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const { name, description, lead, defaultAssigneeType } = req.body;

  const project = await Project.findById(projectId).select("_id");
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  let leadId = null;
  if (lead) {
    const member = await ProjectMember.findOne({
      project: projectObjectId,
      user: new mongoose.Types.ObjectId(lead),
    });
    if (!member) {
      throw new ApiError(400, "Component lead must be a member of this project");
    }
    leadId = member.user;
  }

  if (
    defaultAssigneeType &&
    !AvailableComponentDefaultAssignees.includes(defaultAssigneeType)
  ) {
    throw new ApiError(400, "Invalid defaultAssigneeType");
  }

  let component;
  try {
    component = await Component.create({
      project: projectObjectId,
      name: name.trim(),
      description: typeof description === "string" ? description.trim() : "",
      lead: leadId,
      defaultAssigneeType:
        defaultAssigneeType || ComponentDefaultAssigneeEnum.PROJECT_DEFAULT,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "A component with this name already exists");
    }
    throw error;
  }

  return res
    .status(201)
    .json(new ApiResponse(201, component, "Component created successfully"));
});

const updateComponent = asyncHandler(async (req, res) => {
  const { projectId, componentId } = req.params;
  const { name, description, lead, defaultAssigneeType } = req.body;

  if (!mongoose.Types.ObjectId.isValid(componentId)) {
    throw new ApiError(400, "Invalid component ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const component = await Component.findOne({
    _id: new mongoose.Types.ObjectId(componentId),
    project: projectObjectId,
  });
  if (!component) {
    throw new ApiError(404, "Component not found");
  }

  if (name !== undefined) component.name = name.trim();
  if (description !== undefined) component.description = String(description).trim();
  if (lead !== undefined) {
    if (lead === "" || lead === null) {
      component.lead = null;
    } else {
      const member = await ProjectMember.findOne({
        project: projectObjectId,
        user: new mongoose.Types.ObjectId(lead),
      });
      if (!member) {
        throw new ApiError(400, "Component lead must be a member of this project");
      }
      component.lead = member.user;
    }
  }
  if (defaultAssigneeType !== undefined) {
    component.defaultAssigneeType = defaultAssigneeType;
  }

  try {
    await component.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "A component with this name already exists");
    }
    throw error;
  }

  return res
    .status(200)
    .json(new ApiResponse(200, component, "Component updated successfully"));
});

const deleteComponent = asyncHandler(async (req, res) => {
  const { projectId, componentId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(componentId)) {
    throw new ApiError(400, "Invalid component ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const componentObjectId = new mongoose.Types.ObjectId(componentId);

  const component = await Component.findOneAndDelete({
    _id: componentObjectId,
    project: projectObjectId,
  });
  if (!component) {
    throw new ApiError(404, "Component not found");
  }

  await Task.updateMany(
    { project: projectObjectId },
    { $pull: { components: componentObjectId } }
  );

  return res
    .status(200)
    .json(new ApiResponse(200, component, "Component deleted successfully"));
});

const getVersions = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const project = await Project.findById(projectId).select("workflowColumns");
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const cols =
    Array.isArray(project.workflowColumns) && project.workflowColumns.length > 0
      ? project.workflowColumns
      : DEFAULT_WORKFLOW_COLUMNS;
  const catByStatus = new Map(cols.map((c) => [c.id, c.category]));

  const [versions, tasks] = await Promise.all([
    Version.find({ project: projectObjectId }).sort({ createdAt: -1 }).lean(),
    Task.find({
      project: projectObjectId,
      "fixVersions.0": { $exists: true },
    })
      .select("fixVersions status")
      .lean(),
  ]);

  const statsMap = new Map();
  for (const t of tasks) {
    const cat = catByStatus.get(t.status) || StatusCategoryEnum.TODO;
    for (const vid of t.fixVersions || []) {
      const k = vid.toString();
      if (!statsMap.has(k)) {
        statsMap.set(k, { total: 0, todo: 0, in_progress: 0, done: 0 });
      }
      const s = statsMap.get(k);
      s.total += 1;
      s[cat] = (s[cat] || 0) + 1;
    }
  }

  const enriched = versions.map((v) => ({
    ...v,
    issueCounts: statsMap.get(v._id.toString()) || {
      total: 0,
      todo: 0,
      in_progress: 0,
      done: 0,
    },
  }));

  return res
    .status(200)
    .json(new ApiResponse(200, enriched, "Versions fetched successfully"));
});

const createVersion = asyncHandler(async (req, res) => {
  const { projectId } = req.params;
  const { name, description, status, startDate, releaseDate } = req.body;

  const project = await Project.findById(projectId).select("_id");
  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  if (status && !AvailableVersionStatuses.includes(status)) {
    throw new ApiError(400, "Invalid version status");
  }

  let version;
  try {
    version = await Version.create({
      project: project._id,
      name: name.trim(),
      description: typeof description === "string" ? description.trim() : "",
      status: status || VersionStatusEnum.UNRELEASED,
      startDate: startDate ? new Date(startDate) : null,
      releaseDate: releaseDate ? new Date(releaseDate) : null,
      releasedAt: status === VersionStatusEnum.RELEASED ? new Date() : null,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "A version with this name already exists");
    }
    throw error;
  }

  return res
    .status(201)
    .json(new ApiResponse(201, version, "Version created successfully"));
});

const updateVersion = asyncHandler(async (req, res) => {
  const { projectId, versionId } = req.params;
  const { name, description, status, startDate, releaseDate } = req.body;

  if (!mongoose.Types.ObjectId.isValid(versionId)) {
    throw new ApiError(400, "Invalid version ID");
  }

  const version = await Version.findOne({
    _id: new mongoose.Types.ObjectId(versionId),
    project: new mongoose.Types.ObjectId(projectId),
  });
  if (!version) {
    throw new ApiError(404, "Version not found");
  }

  if (name !== undefined) version.name = name.trim();
  if (description !== undefined) version.description = String(description).trim();
  if (status !== undefined) {
    version.status = status;
    if (status === VersionStatusEnum.RELEASED && !version.releasedAt) {
      version.releasedAt = new Date();
    }
  }
  if (startDate !== undefined) {
    version.startDate = startDate ? new Date(startDate) : null;
  }
  if (releaseDate !== undefined) {
    version.releaseDate = releaseDate ? new Date(releaseDate) : null;
  }

  try {
    await version.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "A version with this name already exists");
    }
    throw error;
  }

  return res
    .status(200)
    .json(new ApiResponse(200, version, "Version updated successfully"));
});

const releaseVersion = asyncHandler(async (req, res) => {
  const { projectId, versionId } = req.params;
  const { moveToVersionId } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(versionId)) {
    throw new ApiError(400, "Invalid version ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const versionObjectId = new mongoose.Types.ObjectId(versionId);

  const [project, version] = await Promise.all([
    Project.findById(projectId),
    Version.findOne({ _id: versionObjectId, project: projectObjectId }),
  ]);

  if (!project || !version) {
    throw new ApiError(404, "Version not found");
  }

  let movedCount = 0;
  if (moveToVersionId) {
    if (moveToVersionId === versionId) {
      throw new ApiError(400, "Cannot move issues to the same version");
    }
    const targetVersion = await Version.findOne({
      _id: new mongoose.Types.ObjectId(moveToVersionId),
      project: projectObjectId,
    });
    if (!targetVersion) {
      throw new ApiError(404, "Target version not found in this project");
    }
    const cols =
      Array.isArray(project.workflowColumns) &&
      project.workflowColumns.length > 0
        ? project.workflowColumns
        : DEFAULT_WORKFLOW_COLUMNS;
    const doneStatuses = cols
      .filter((c) => c.category === StatusCategoryEnum.DONE)
      .map((c) => c.id);

    const unfinished = await Task.find({
      project: projectObjectId,
      fixVersions: versionObjectId,
      status: { $nin: doneStatuses },
    }).select("_id");

    if (unfinished.length > 0) {
      const ids = unfinished.map((t) => t._id);
      await Task.updateMany(
        { _id: { $in: ids } },
        { $addToSet: { fixVersions: targetVersion._id } }
      );
      await Task.updateMany(
        { _id: { $in: ids } },
        { $pull: { fixVersions: versionObjectId } }
      );
      movedCount = unfinished.length;
    }
  }

  version.status = VersionStatusEnum.RELEASED;
  version.releasedAt = new Date();
  await version.save();

  return res.status(200).json(
    new ApiResponse(
      200,
      { version, movedIncompleteCount: movedCount },
      "Version released successfully"
    )
  );
});

const deleteVersion = asyncHandler(async (req, res) => {
  const { projectId, versionId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(versionId)) {
    throw new ApiError(400, "Invalid version ID");
  }

  const projectObjectId = new mongoose.Types.ObjectId(projectId);
  const versionObjectId = new mongoose.Types.ObjectId(versionId);

  const version = await Version.findOneAndDelete({
    _id: versionObjectId,
    project: projectObjectId,
  });
  if (!version) {
    throw new ApiError(404, "Version not found");
  }

  await Task.updateMany(
    { project: projectObjectId },
    {
      $pull: {
        fixVersions: versionObjectId,
        affectedVersions: versionObjectId,
      },
    }
  );

  return res
    .status(200)
    .json(new ApiResponse(200, version, "Version deleted successfully"));
});

export {
  getProjects,
  getProjectById,
  createProject,
  updateProject,
  deleteProject,
  updateProjectWorkflow,
  updateProjectLabels,
  getProjectSummary,
  getProjectActivity,
  getComponents,
  createComponent,
  updateComponent,
  deleteComponent,
  getVersions,
  createVersion,
  updateVersion,
  releaseVersion,
  deleteVersion,
  addMemberToProject,
  getProjectMembers,
  updateMemberRole,
  deleteMember,
};
