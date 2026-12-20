export const UserRolesEnum = {
  ADMIN: "admin",
  PROJECT_ADMIN: "project_admin",
  MEMBER: "member",
};

export const ROLE_LABELS = {
  admin: "Admin",
  project_admin: "Project Admin",
  member: "Member",
};

export const TaskStatusEnum = {
  TODO: "todo",
  IN_PROGRESS: "in_progress",
  DONE: "done",
};

export const TASK_STATUS_META = [
  { key: "todo", label: "To Do" },
  { key: "in_progress", label: "In Progress" },
  { key: "done", label: "Done" },
];

export const STATUS_LABELS = {
  todo: "To Do",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
};

export const ProjectTypeEnum = {
  SCRUM: "scrum",
  KANBAN: "kanban",
};

export const PROJECT_TYPES = [
  { key: "scrum", label: "Scrum" },
  { key: "kanban", label: "Kanban" },
];

export const IssueTypeEnum = {
  EPIC: "epic",
  STORY: "story",
  TASK: "task",
  BUG: "bug",
  SUBTASK: "subtask",
};

export const ISSUE_TYPES = [
  { key: "epic", label: "Epic", color: "#6554C0" },
  { key: "story", label: "Story", color: "#36B37E" },
  { key: "task", label: "Task", color: "#2684FF" },
  { key: "bug", label: "Bug", color: "#FF5630" },
  { key: "subtask", label: "Subtask", color: "#00B8D9" },
];

export const ISSUE_TYPE_LABELS = Object.fromEntries(
  ISSUE_TYPES.map((t) => [t.key, t.label])
);

export const IssuePriorityEnum = {
  HIGHEST: "highest",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
  LOWEST: "lowest",
};

export const ISSUE_PRIORITIES = [
  { key: "highest", label: "Highest", color: "#CD1317" },
  { key: "high", label: "High", color: "#E97F33" },
  { key: "medium", label: "Medium", color: "#E9A800" },
  { key: "low", label: "Low", color: "#2A8735" },
  { key: "lowest", label: "Lowest", color: "#57A55A" },
];

export const ISSUE_PRIORITY_LABELS = Object.fromEntries(
  ISSUE_PRIORITIES.map((p) => [p.key, p.label])
);

export const StatusCategoryEnum = {
  TODO: "todo",
  IN_PROGRESS: "in_progress",
  DONE: "done",
};

export const STATUS_CATEGORIES = [
  { key: "todo", label: "To Do", color: "#64748b" },
  { key: "in_progress", label: "In Progress", color: "#2563eb" },
  { key: "done", label: "Done", color: "#16a34a" },
];

export const DEFAULT_WORKFLOW_COLUMNS = [
  { id: "todo", name: "To Do", category: "todo", wipLimit: null, order: 0 },
  {
    id: "in_progress",
    name: "In Progress",
    category: "in_progress",
    wipLimit: null,
    order: 1,
  },
  {
    id: "in_review",
    name: "In Review",
    category: "in_progress",
    wipLimit: null,
    order: 2,
  },
  { id: "done", name: "Done", category: "done", wipLimit: null, order: 3 },
];

export const IssueLinkTypeEnum = {
  BLOCKS: "blocks",
  IS_BLOCKED_BY: "is_blocked_by",
  RELATES_TO: "relates_to",
  DUPLICATES: "duplicates",
  IS_DUPLICATED_BY: "is_duplicated_by",
};

export const LINK_TYPES = [
  { key: "blocks", label: "blocks", inverse: "is_blocked_by" },
  { key: "is_blocked_by", label: "is blocked by", inverse: "blocks" },
  { key: "relates_to", label: "relates to", inverse: "relates_to" },
  { key: "duplicates", label: "duplicates", inverse: "is_duplicated_by" },
  { key: "is_duplicated_by", label: "is duplicated by", inverse: "duplicates" },
];

export const isKnownProjectRole = (role) =>
  role === UserRolesEnum.ADMIN ||
  role === UserRolesEnum.PROJECT_ADMIN ||
  role === UserRolesEnum.MEMBER;

export const canManageProject = (role) => role === UserRolesEnum.ADMIN;
export const canManageWorkflow = (role) => role === UserRolesEnum.ADMIN;
export const canManageMembers = (role) => role === UserRolesEnum.ADMIN;
export const canManageNotes = (role) => role === UserRolesEnum.ADMIN;

export const canCreateOrEditIssues = (role) => isKnownProjectRole(role);
export const canManageTasks = (role) => isKnownProjectRole(role);
export const canManageSubtaskStructure = (role) => isKnownProjectRole(role);

export const canDeleteIssue = (role) =>
  role === UserRolesEnum.ADMIN || role === UserRolesEnum.PROJECT_ADMIN;
export const canManageSprints = (role) =>
  role === UserRolesEnum.ADMIN || role === UserRolesEnum.PROJECT_ADMIN;
export const canManageVersionsAndComponents = (role) =>
  role === UserRolesEnum.ADMIN || role === UserRolesEnum.PROJECT_ADMIN;
