export const UserRolesEnum = {
  ADMIN: "admin",
  PROJECT_ADMIN: "project_admin",
  MEMBER: "member",
};

export const AvailableUserRoles = Object.values(UserRolesEnum);

export const TaskStatusEnum = {
  TODO: "todo",
  IN_PROGRESS: "in_progress",
  DONE: "done",
};

export const AvailableTaskStatuses = Object.values(TaskStatusEnum);

export const ProjectTypeEnum = {
  SCRUM: "scrum",
  KANBAN: "kanban",
};

export const AvailableProjectTypes = Object.values(ProjectTypeEnum);

export const IssueTypeEnum = {
  EPIC: "epic",
  STORY: "story",
  TASK: "task",
  BUG: "bug",
  SUBTASK: "subtask",
};

export const AvailableIssueTypes = Object.values(IssueTypeEnum);

export const IssuePriorityEnum = {
  HIGHEST: "highest",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
  LOWEST: "lowest",
};

export const AvailableIssuePriorities = Object.values(IssuePriorityEnum);

export const StatusCategoryEnum = {
  TODO: "todo",
  IN_PROGRESS: "in_progress",
  DONE: "done",
};

export const AvailableStatusCategories = Object.values(StatusCategoryEnum);

export const IssueLinkTypeEnum = {
  BLOCKS: "blocks",
  IS_BLOCKED_BY: "is_blocked_by",
  RELATES_TO: "relates_to",
  DUPLICATES: "duplicates",
  IS_DUPLICATED_BY: "is_duplicated_by",
};

export const AvailableIssueLinkTypes = Object.values(IssueLinkTypeEnum);

export const SprintStatusEnum = {
  PLANNED: "planned",
  ACTIVE: "active",
  COMPLETED: "completed",
};

export const AvailableSprintStatuses = Object.values(SprintStatusEnum);

export const ComponentDefaultAssigneeEnum = {
  PROJECT_DEFAULT: "project_default",
  COMPONENT_LEAD: "component_lead",
  UNASSIGNED: "unassigned",
};

export const AvailableComponentDefaultAssignees = Object.values(
  ComponentDefaultAssigneeEnum
);

export const VersionStatusEnum = {
  UNRELEASED: "unreleased",
  RELEASED: "released",
  ARCHIVED: "archived",
};

export const AvailableVersionStatuses = Object.values(VersionStatusEnum);

export const DEFAULT_WORKFLOW_COLUMNS = [
  {
    id: "todo",
    name: "To Do",
    category: StatusCategoryEnum.TODO,
    wipLimit: null,
    order: 0,
  },
  {
    id: "in_progress",
    name: "In Progress",
    category: StatusCategoryEnum.IN_PROGRESS,
    wipLimit: null,
    order: 1,
  },
  {
    id: "in_review",
    name: "In Review",
    category: StatusCategoryEnum.IN_PROGRESS,
    wipLimit: null,
    order: 2,
  },
  {
    id: "done",
    name: "Done",
    category: StatusCategoryEnum.DONE,
    wipLimit: null,
    order: 3,
  },
];

export const USER_TEMPORARY_TOKEN_EXPIRY = 20 * 60 * 1000; // 20 minutes
