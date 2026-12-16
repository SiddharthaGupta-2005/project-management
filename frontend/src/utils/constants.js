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
  done: "Done",
};

export const canManageProject = (role) => role === UserRolesEnum.ADMIN;
export const canManageMembers = (role) => role === UserRolesEnum.ADMIN;
export const canManageNotes = (role) => role === UserRolesEnum.ADMIN;
export const canManageTasks = (role) =>
  role === UserRolesEnum.ADMIN || role === UserRolesEnum.PROJECT_ADMIN;
export const canManageSubtaskStructure = (role) =>
  role === UserRolesEnum.ADMIN || role === UserRolesEnum.PROJECT_ADMIN;
