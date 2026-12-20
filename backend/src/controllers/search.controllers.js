import mongoose from "mongoose";
import { Component } from "../models/component.models.js";
import { Project } from "../models/project.models.js";
import { ProjectMember } from "../models/projectmember.models.js";
import { SavedFilter } from "../models/saved-filter.models.js";
import { Sprint } from "../models/sprint.models.js";
import { Task } from "../models/task.models.js";
import { Version } from "../models/version.models.js";
import { ApiError } from "../utils/api-error.js";
import {
  ApiResponse,
  buildPagination,
  parsePagination,
} from "../utils/api-response.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  IssueTypeEnum,
  SprintStatusEnum,
  StatusCategoryEnum,
} from "../utils/constants.js";
import { parseJqlToMongoose } from "../utils/jql.js";

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildJqlContext = async (scopedProjectIds, currentUserId) => {
  const [projects, members, sprints, components, versions, epics] =
    await Promise.all([
      Project.find({ _id: { $in: scopedProjectIds } })
        .select("workflowColumns")
        .lean(),
      ProjectMember.find({ project: { $in: scopedProjectIds } })
        .populate("user", "username")
        .lean(),
      Sprint.find({ project: { $in: scopedProjectIds } })
        .select("name status")
        .lean(),
      Component.find({ project: { $in: scopedProjectIds } })
        .select("name")
        .lean(),
      Version.find({ project: { $in: scopedProjectIds } })
        .select("name")
        .lean(),
      Task.find({
        project: { $in: scopedProjectIds },
        issueType: IssueTypeEnum.EPIC,
      })
        .select("issueKey")
        .lean(),
    ]);

  const usernamesToIds = new Map();
  for (const m of members) {
    if (m.user?.username) {
      usernamesToIds.set(m.user.username.toLowerCase(), m.user._id);
    }
  }

  const openSprintIds = [];
  const sprintNamesToIds = new Map();
  for (const s of sprints) {
    if (s.status === SprintStatusEnum.ACTIVE) {
      openSprintIds.push(s._id);
    }
    if (s.name) {
      sprintNamesToIds.set(s.name.toLowerCase(), s._id);
    }
  }

  const componentNamesToIds = new Map();
  for (const c of components) {
    if (c.name) componentNamesToIds.set(c.name.toLowerCase(), c._id);
  }

  const versionNamesToIds = new Map();
  for (const v of versions) {
    if (v.name) versionNamesToIds.set(v.name.toLowerCase(), v._id);
  }

  const epicKeysToIds = new Map();
  for (const e of epics) {
    if (e.issueKey) epicKeysToIds.set(e.issueKey.toUpperCase(), e._id);
  }

  const catSets = {
    [StatusCategoryEnum.TODO]: new Set(["todo"]),
    [StatusCategoryEnum.IN_PROGRESS]: new Set(["in_progress", "in_review"]),
    [StatusCategoryEnum.DONE]: new Set(["done"]),
  };
  for (const p of projects) {
    const cols =
      Array.isArray(p.workflowColumns) && p.workflowColumns.length > 0
        ? p.workflowColumns
        : DEFAULT_WORKFLOW_COLUMNS;
    for (const col of cols) {
      if (catSets[col.category]) {
        catSets[col.category].add(col.id);
      }
    }
  }

  return {
    currentUserId,
    openSprintIds,
    usernamesToIds,
    sprintNamesToIds,
    componentNamesToIds,
    versionNamesToIds,
    epicKeysToIds,
    categoryToStatuses: {
      todo: Array.from(catSets.todo),
      in_progress: Array.from(catSets.in_progress),
      done: Array.from(catSets.done),
    },
  };
};

const searchIssues = asyncHandler(async (req, res) => {
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);
  const { page, limit, skip } = parsePagination(req.query);
  const {
    projectId,
    jql,
    status,
    issueType,
    priority,
    assignedTo,
    reporter,
    sprint,
    epic,
    label,
    component,
    fixVersion,
    q,
    search,
    sortBy,
  } = req.query || {};

  const memberships = await ProjectMember.find({ user: userObjectId })
    .select("project")
    .lean();
  const memberProjectIds = memberships.map((m) => m.project);

  let scopedProjectIds = memberProjectIds;
  if (projectId) {
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
      throw new ApiError(400, "Invalid project ID");
    }
    const isMember = memberProjectIds.some((id) => id.toString() === projectId);
    if (!isMember) {
      throw new ApiError(404, "Project not found or you are not a member");
    }
    scopedProjectIds = [new mongoose.Types.ObjectId(projectId)];
  }

  if (scopedProjectIds.length === 0) {
    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          [],
          "Issues fetched successfully",
          buildPagination(page, limit, 0)
        )
      );
  }

  let queryFilter = { project: { $in: scopedProjectIds } };
  let sortOrder = { updatedAt: -1 };

  if (typeof jql === "string" && jql.trim()) {
    const ctx = await buildJqlContext(scopedProjectIds, req.user._id);
    const compiled = parseJqlToMongoose(jql, ctx);
    if (Object.keys(compiled.filter).length > 0) {
      queryFilter = { $and: [queryFilter, compiled.filter] };
    }
    sortOrder = compiled.sort;
  } else {
    if (status) queryFilter.status = String(status);
    if (issueType) queryFilter.issueType = String(issueType);
    if (priority) queryFilter.priority = String(priority);
    if (label) queryFilter.labels = String(label);
    if (assignedTo === "unassigned") {
      queryFilter.assignedTo = null;
    } else if (assignedTo === "me") {
      queryFilter.assignedTo = userObjectId;
    } else if (assignedTo && mongoose.Types.ObjectId.isValid(assignedTo)) {
      queryFilter.assignedTo = new mongoose.Types.ObjectId(assignedTo);
    }
    if (reporter === "me") {
      queryFilter.reporter = userObjectId;
    } else if (reporter && mongoose.Types.ObjectId.isValid(reporter)) {
      queryFilter.reporter = new mongoose.Types.ObjectId(reporter);
    }
    if (sprint === "backlog") {
      queryFilter.sprint = null;
    } else if (sprint && mongoose.Types.ObjectId.isValid(sprint)) {
      queryFilter.sprint = new mongoose.Types.ObjectId(sprint);
    }
    if (epic && mongoose.Types.ObjectId.isValid(epic)) {
      queryFilter.epic = new mongoose.Types.ObjectId(epic);
    }
    if (component && mongoose.Types.ObjectId.isValid(component)) {
      queryFilter.components = new mongoose.Types.ObjectId(component);
    }
    if (fixVersion && mongoose.Types.ObjectId.isValid(fixVersion)) {
      queryFilter.fixVersions = new mongoose.Types.ObjectId(fixVersion);
    }
    const textSearch = typeof q === "string" ? q : search;
    if (typeof textSearch === "string" && textSearch.trim()) {
      const rx = new RegExp(escapeRegex(textSearch.trim()), "i");
      queryFilter.$or = [{ title: rx }, { description: rx }, { issueKey: rx }];
    }
    const sortMap = {
      rank: { rank: 1, createdAt: -1 },
      createdAt: { createdAt: -1 },
      updatedAt: { updatedAt: -1 },
      dueDate: { dueDate: 1 },
    };
    sortOrder = sortMap[sortBy] || { updatedAt: -1 };
  }

  const [total, tasks] = await Promise.all([
    Task.countDocuments(queryFilter),
    Task.find(queryFilter)
      .populate("project", "_id name key projectType")
      .populate("assignedTo", "avatar username fullName email")
      .populate("reporter", "avatar username fullName email")
      .populate("epic", "_id title issueKey issueType")
      .populate("sprint", "_id name status")
      .populate("components", "_id name")
      .populate("fixVersions", "_id name status")
      .sort(sortOrder)
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        tasks,
        "Issues fetched successfully",
        buildPagination(page, limit, total)
      )
    );
});

const getFilters = asyncHandler(async (req, res) => {
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);
  const { projectId } = req.query || {};

  const memberships = await ProjectMember.find({ user: userObjectId })
    .select("project")
    .lean();
  const memberProjectIds = memberships.map((m) => m.project);

  const query = {
    $or: [
      { owner: userObjectId },
      {
        isSharedWithProject: true,
        project: { $in: memberProjectIds },
      },
    ],
  };

  if (projectId) {
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
      throw new ApiError(400, "Invalid project ID");
    }
    query.project = new mongoose.Types.ObjectId(projectId);
  }

  const filters = await SavedFilter.find(query)
    .populate("owner", "username fullName avatar")
    .populate("project", "_id name key")
    .sort({ createdAt: -1 })
    .lean();

  return res
    .status(200)
    .json(new ApiResponse(200, filters, "Saved filters fetched successfully"));
});

const createFilter = asyncHandler(async (req, res) => {
  const { name, description, project, jql, filterParams, isSharedWithProject } =
    req.body;
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);

  let projectObjectId = null;
  if (project) {
    if (!mongoose.Types.ObjectId.isValid(project)) {
      throw new ApiError(400, "Invalid project ID");
    }
    const member = await ProjectMember.findOne({
      project: new mongoose.Types.ObjectId(project),
      user: userObjectId,
    });
    if (!member) {
      throw new ApiError(404, "Project not found or you are not a member");
    }
    projectObjectId = member.project;
  }

  if (typeof jql === "string" && jql.trim()) {
    parseJqlToMongoose(jql, { currentUserId: req.user._id });
  }

  const filter = await SavedFilter.create({
    name: name.trim(),
    description: typeof description === "string" ? description.trim() : "",
    owner: userObjectId,
    project: projectObjectId,
    jql: typeof jql === "string" ? jql.trim() : "",
    filterParams:
      filterParams && typeof filterParams === "object" ? filterParams : {},
    isSharedWithProject: Boolean(isSharedWithProject && projectObjectId),
  });

  return res
    .status(201)
    .json(new ApiResponse(201, filter, "Saved filter created successfully"));
});

const updateFilter = asyncHandler(async (req, res) => {
  const { filterId } = req.params;
  const {
    name,
    description,
    jql,
    filterParams,
    isSharedWithProject,
    toggleStar,
  } = req.body;

  if (!mongoose.Types.ObjectId.isValid(filterId)) {
    throw new ApiError(400, "Invalid filter ID");
  }

  const filter = await SavedFilter.findById(filterId);
  if (!filter) {
    throw new ApiError(404, "Saved filter not found");
  }

  const userIdStr = req.user._id.toString();
  const isOwner = filter.owner.toString() === userIdStr;

  if (toggleStar) {
    if (!isOwner) {
      if (!filter.isSharedWithProject || !filter.project) {
        throw new ApiError(403, "You do not have access to this filter");
      }
      const member = await ProjectMember.findOne({
        project: filter.project,
        user: new mongoose.Types.ObjectId(req.user._id),
      });
      if (!member) {
        throw new ApiError(403, "You do not have access to this filter");
      }
    }
    const alreadyStarred = (filter.starredBy || []).some(
      (id) => id.toString() === userIdStr
    );
    if (alreadyStarred) {
      filter.starredBy = filter.starredBy.filter(
        (id) => id.toString() !== userIdStr
      );
    } else {
      filter.starredBy.push(new mongoose.Types.ObjectId(req.user._id));
    }
    await filter.save();
    return res
      .status(200)
      .json(new ApiResponse(200, filter, "Saved filter updated successfully"));
  }

  if (!isOwner) {
    throw new ApiError(403, "Only the filter owner can edit this filter");
  }

  if (typeof jql === "string" && jql.trim()) {
    parseJqlToMongoose(jql, { currentUserId: req.user._id });
  }

  if (name !== undefined) filter.name = name.trim();
  if (description !== undefined) filter.description = String(description).trim();
  if (jql !== undefined) filter.jql = String(jql).trim();
  if (filterParams !== undefined && typeof filterParams === "object") {
    filter.filterParams = filterParams;
  }
  if (isSharedWithProject !== undefined) {
    filter.isSharedWithProject = Boolean(isSharedWithProject && filter.project);
  }

  await filter.save();

  return res
    .status(200)
    .json(new ApiResponse(200, filter, "Saved filter updated successfully"));
});

const deleteFilter = asyncHandler(async (req, res) => {
  const { filterId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(filterId)) {
    throw new ApiError(400, "Invalid filter ID");
  }

  const filter = await SavedFilter.findById(filterId);
  if (!filter) {
    throw new ApiError(404, "Saved filter not found");
  }

  if (filter.owner.toString() !== req.user._id.toString()) {
    throw new ApiError(403, "Only the filter owner can delete this filter");
  }

  await SavedFilter.findByIdAndDelete(filter._id);

  return res
    .status(200)
    .json(new ApiResponse(200, filter, "Saved filter deleted successfully"));
});

const getYourWork = asyncHandler(async (req, res) => {
  const userObjectId = new mongoose.Types.ObjectId(req.user._id);
  const memberships = await ProjectMember.find({ user: userObjectId })
    .populate("project", "_id name key projectType updatedAt")
    .lean();

  const memberProjectIds = memberships
    .filter((m) => m.project)
    .map((m) => m.project._id);

  const recentProjects = memberships
    .filter((m) => m.project)
    .map((m) => ({ ...m.project, role: m.role }))
    .sort(
      (a, b) =>
        new Date(b.updatedAt || 0).getTime() -
        new Date(a.updatedAt || 0).getTime()
    )
    .slice(0, 8);

  if (memberProjectIds.length === 0) {
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          assignedToMe: [],
          reportedByMe: [],
          watching: [],
          recentProjects: [],
        },
        "Your work fetched successfully"
      )
    );
  }

  const basePopulate = (query) =>
    query
      .populate("project", "_id name key projectType")
      .populate("assignedTo", "username fullName avatar")
      .populate("reporter", "username fullName avatar")
      .sort({ updatedAt: -1 })
      .limit(25)
      .lean();

  const [assignedToMe, reportedByMe, watching] = await Promise.all([
    basePopulate(
      Task.find({
        project: { $in: memberProjectIds },
        assignedTo: userObjectId,
      })
    ),
    basePopulate(
      Task.find({
        project: { $in: memberProjectIds },
        reporter: userObjectId,
      })
    ),
    basePopulate(
      Task.find({
        project: { $in: memberProjectIds },
        watchers: userObjectId,
      })
    ),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        assignedToMe,
        reportedByMe,
        watching,
        recentProjects,
      },
      "Your work fetched successfully"
    )
  );
});

export { searchIssues, getYourWork, getFilters, createFilter, updateFilter, deleteFilter };
