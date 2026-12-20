import { DEFAULT_WORKFLOW_COLUMNS } from "../utils/constants.js";

let idCounter = 100;
const nextId = (prefix) => `${prefix}_${++idCounter}`;

const DEMO_USERS = [
  {
    _id: "u_1",
    username: "ananya",
    fullName: "Ananya Rao",
    email: "ananya@projectcamp.dev",
    isEmailVerified: true,
  },
  {
    _id: "u_2",
    username: "kabir",
    fullName: "Kabir Sen",
    email: "kabir@projectcamp.dev",
    isEmailVerified: true,
  },
  {
    _id: "u_3",
    username: "meera",
    fullName: "Meera Nair",
    email: "meera@projectcamp.dev",
    isEmailVerified: true,
  },
];

function paginateList(items, params = {}) {
  const parsedPage = Number.parseInt(params?.page, 10);
  const page = Math.max(1, Number.isFinite(parsedPage) ? parsedPage : 1);
  const parsedLimit = Number.parseInt(params?.limit, 10);
  const limit = Math.min(
    100,
    Math.max(1, Number.isFinite(parsedLimit) ? parsedLimit : 50)
  );
  const total = items.length;
  const skip = (page - 1) * limit;
  const data = items.slice(skip, skip + limit);
  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    },
  };
}

function createInitialDemoState() {
  return {
    users: DEMO_USERS.map((u) => ({ ...u })),
    currentUser: { ...DEMO_USERS[0] },
    projects: [
      {
        _id: "p_1",
        key: "CORE",
        projectType: "scrum",
        issueSequence: 5,
        workflowColumns: DEFAULT_WORKFLOW_COLUMNS.map((c) => ({ ...c })),
        labels: ["security", "auth", "api", "backend"],
        name: "Core Platform v2",
        description:
          "API authentication hardening, permission audit, and workspace release milestones.",
        createdBy: DEMO_USERS[0],
        createdAt: "2026-11-18T09:00:00.000Z",
      },
      {
        _id: "p_2",
        key: "DES",
        projectType: "kanban",
        issueSequence: 2,
        workflowColumns: DEFAULT_WORKFLOW_COLUMNS.map((c) => ({ ...c })),
        labels: ["ui", "a11y", "tokens"],
        name: "Design System Refresh",
        description:
          "Typography tokens, accessible form primitives, and component documentation.",
        createdBy: DEMO_USERS[0],
        createdAt: "2026-12-01T11:30:00.000Z",
      },
    ],
    members: [
      { project: "p_1", user: DEMO_USERS[0], role: "admin", createdAt: "2026-11-18T09:00:00.000Z" },
      { project: "p_1", user: DEMO_USERS[1], role: "project_admin", createdAt: "2026-11-19T10:00:00.000Z" },
      { project: "p_1", user: DEMO_USERS[2], role: "member", createdAt: "2026-11-20T14:20:00.000Z" },
      { project: "p_2", user: DEMO_USERS[0], role: "admin", createdAt: "2026-12-01T11:30:00.000Z" },
      { project: "p_2", user: DEMO_USERS[2], role: "member", createdAt: "2026-12-02T08:45:00.000Z" },
    ],
    tasks: [
      {
        _id: "t_0",
        project: "p_1",
        issueNumber: 1,
        issueKey: "CORE-1",
        issueType: "epic",
        priority: "high",
        title: "Auth & RBAC Hardening",
        description: "End-to-end security hardening for auth and RBAC.",
        status: "in_progress",
        storyPoints: 13,
        labels: ["security"],
        startDate: "2026-12-01T00:00:00.000Z",
        dueDate: "2026-12-28T00:00:00.000Z",
        assignedTo: DEMO_USERS[0],
        assignedBy: DEMO_USERS[0],
        reporter: DEMO_USERS[0],
        watchers: [DEMO_USERS[0]],
        attachments: [],
        rank: 500,
        createdAt: "2026-12-01T09:00:00.000Z",
      },
      {
        _id: "t_1",
        project: "p_1",
        issueNumber: 2,
        issueKey: "CORE-2",
        issueType: "story",
        priority: "highest",
        epic: { _id: "t_0", issueKey: "CORE-1", title: "Auth & RBAC Hardening" },
        sprint: "sp_2",
        storyPoints: 5,
        labels: ["auth", "security"],
        title: "Implement refresh token rotation on auth routes",
        description:
          "Ensure expired access tokens rotate cleanly using httpOnly cookies and reject reused refresh tokens.",
        status: "done",
        timeSpentMinutes: 150,
        remainingEstimateMinutes: 0,
        assignedTo: DEMO_USERS[0],
        assignedBy: DEMO_USERS[0],
        reporter: DEMO_USERS[0],
        watchers: [DEMO_USERS[0], DEMO_USERS[1]],
        attachments: [
          {
            url: "#demo-auth-flow.pdf",
            mimetype: "application/pdf",
            size: 248320,
          },
        ],
        rank: 1000,
        startDate: "2026-12-04T00:00:00.000Z",
        dueDate: "2026-12-14T00:00:00.000Z",
        resolvedAt: "2026-12-12T10:00:00.000Z",
        createdAt: "2026-12-04T10:15:00.000Z",
      },
      {
        _id: "t_2",
        project: "p_1",
        issueNumber: 3,
        issueKey: "CORE-3",
        issueType: "bug",
        priority: "high",
        epic: { _id: "t_0", issueKey: "CORE-1", title: "Auth & RBAC Hardening" },
        sprint: "sp_2",
        storyPoints: 3,
        labels: ["backend"],
        title: "Verify role-based guards for notes and subtasks",
        description:
          "Confirm Members can toggle subtask completion without editing subtask titles or creating project notes.",
        status: "in_progress",
        timeSpentMinutes: 60,
        remainingEstimateMinutes: 120,
        assignedTo: DEMO_USERS[1],
        assignedBy: DEMO_USERS[0],
        reporter: DEMO_USERS[0],
        watchers: [DEMO_USERS[0], DEMO_USERS[1]],
        attachments: [
          {
            url: "#demo-rbac-matrix.png",
            mimetype: "image/png",
            size: 142800,
          },
        ],
        rank: 2000,
        startDate: "2026-12-09T00:00:00.000Z",
        dueDate: "2026-12-22T00:00:00.000Z",
        createdAt: "2026-12-09T14:40:00.000Z",
      },
      {
        _id: "t_3",
        project: "p_1",
        issueNumber: 4,
        issueKey: "CORE-4",
        issueType: "task",
        priority: "medium",
        epic: { _id: "t_0", issueKey: "CORE-1", title: "Auth & RBAC Hardening" },
        sprint: "sp_3",
        storyPoints: 2,
        labels: ["api"],
        title: "Configure Multer file size and MIME type limits",
        description:
          "Restrict uploads to images, PDFs, and office docs up to 5 MB per attachment in public/images.",
        status: "todo",
        assignedTo: DEMO_USERS[2],
        assignedBy: DEMO_USERS[1],
        reporter: DEMO_USERS[1],
        watchers: [DEMO_USERS[2]],
        attachments: [],
        rank: 3000,
        createdAt: "2026-12-12T09:10:00.000Z",
      },
      {
        _id: "t_4",
        project: "p_2",
        issueNumber: 1,
        issueKey: "DES-1",
        issueType: "story",
        priority: "medium",
        storyPoints: 3,
        labels: ["a11y", "tokens"],
        title: "Audit color contrast on warm paper surfaces",
        description:
          "Verify all status badges and secondary text pass WCAG AA 4.5:1 contrast ratios.",
        status: "in_progress",
        assignedTo: DEMO_USERS[2],
        assignedBy: DEMO_USERS[0],
        reporter: DEMO_USERS[0],
        watchers: [DEMO_USERS[0]],
        attachments: [],
        rank: 1000,
        createdAt: "2026-12-11T16:00:00.000Z",
      },
    ],
    sprints: [
      {
        _id: "sp_1",
        project: "p_1",
        name: "Sprint 1",
        goal: "Foundation & token schema",
        status: "completed",
        committedPoints: 8,
        completedPoints: 8,
        startDate: "2026-11-20T00:00:00.000Z",
        endDate: "2026-12-03T00:00:00.000Z",
      },
      {
        _id: "sp_2",
        project: "p_1",
        name: "Sprint 2",
        goal: "Auth rotation & RBAC verification",
        status: "active",
        committedPoints: 8,
        completedPoints: 5,
        startDate: "2026-12-04T00:00:00.000Z",
        endDate: "2026-12-18T00:00:00.000Z",
      },
      {
        _id: "sp_3",
        project: "p_1",
        name: "Sprint 3",
        goal: "Upload limits & API polish",
        status: "planned",
        committedPoints: 2,
      },
    ],
    components: [
      {
        _id: "comp_1",
        project: "p_1",
        name: "Auth & Session",
        description: "JWT cookies, refresh rotation, and RBAC middleware",
        lead: DEMO_USERS[0],
        defaultAssigneeType: "component_lead",
      },
    ],
    versions: [
      {
        _id: "ver_1",
        project: "p_1",
        name: "v2.0.0",
        description: "Core Jira Software release",
        status: "unreleased",
        startDate: "2026-12-01T00:00:00.000Z",
        releaseDate: "2026-12-30T00:00:00.000Z",
      },
    ],
    comments: [
      {
        _id: "c_1",
        task: "t_2",
        project: "p_1",
        author: DEMO_USERS[0],
        body: "Please verify `@kabir` can transition status and log work.",
        createdAt: "2026-12-10T09:00:00.000Z",
      },
    ],
    worklogs: [
      {
        _id: "wl_1",
        task: "t_1",
        project: "p_1",
        author: DEMO_USERS[0],
        timeSpentMinutes: 150,
        description: "Implemented token rotation and unit tests",
        startedAt: "2026-12-08T10:00:00.000Z",
      },
    ],
    filters: [
      {
        _id: "flt_1",
        name: "High Priority Bugs",
        project: "p_1",
        jql: "type = bug AND priority in (high, highest)",
        isSharedWithProject: true,
      },
    ],
    notifications: [
      {
        _id: "notif_1",
        recipient: "u_1",
        project: "p_1",
        task: "t_2",
        issueKey: "CORE-3",
        type: "mentioned",
        title: "Kabir mentioned you on CORE-3",
        body: "Verify role-based guards for notes and subtasks",
        isRead: false,
        createdAt: "2026-12-12T10:00:00.000Z",
      },
    ],
    subtasks: [
      { _id: "st_1", task: "t_2", title: "Test Member PUT /st/:subTaskId with isCompleted", isCompleted: true, createdBy: DEMO_USERS[0] },
      { _id: "st_2", task: "t_2", title: "Reject Member attempts to rename subtask title", isCompleted: true, createdBy: DEMO_USERS[0] },
      { _id: "st_3", task: "t_2", title: "Verify Project Admin cannot create or delete notes", isCompleted: false, createdBy: DEMO_USERS[1] },
      { _id: "st_4", task: "t_3", title: "Add 5 MB per-file limit in Multer config", isCompleted: false, createdBy: DEMO_USERS[1] },
      { _id: "st_5", task: "t_1", title: "Clear cookies on POST /api/v1/auth/logout", isCompleted: true, createdBy: DEMO_USERS[0] },
    ],
    notes: [
      {
        _id: "n_1",
        project: "p_1",
        content:
          "Release Checklist — Dec 2026:\n• Run MongoDB compound index check on ProjectMember (user + project).\n• Confirm SMTP credentials in .env before inviting external team members.\n• Health check endpoint /api/v1/healthcheck/ is wired to the sidebar indicator.",
        createdBy: DEMO_USERS[0],
        createdAt: "2026-12-10T12:00:00.000Z",
      },
      {
        _id: "n_2",
        project: "p_1",
        content:
          "Architecture Decision: Keep project-scoped roles inside ProjectMember so a single user can be an Admin on one project and a Member on another.",
        createdBy: DEMO_USERS[0],
        createdAt: "2026-12-06T17:30:00.000Z",
      },
      {
        _id: "n_3",
        project: "p_2",
        content:
          "Design Principle: Warm alabaster canvas (#F8F7F4), forest pine accent (#1F5C4A), crisp 1px borders, and zero decorative gradients.",
        createdBy: DEMO_USERS[0],
        createdAt: "2026-12-03T10:00:00.000Z",
      },
    ],
  };
}

let state = createInitialDemoState();

export function resetDemoState() {
  state = createInitialDemoState();
}

export function setDemoUserRole(projectId, newRole) {
  const member = state.members.find(
    (m) => m.project === projectId && m.user._id === state.currentUser._id
  );
  if (member) {
    member.role = newRole;
  }
}

export const demoApi = {
  healthCheck: async () => ({
    data: { status: "OK", mode: "demo", timestamp: new Date().toISOString() },
  }),

  getCurrentUser: async () => ({ data: state.currentUser }),

  changePassword: async () => ({ message: "Password changed (demo mode)" }),

  resendVerification: async () => ({
    message: "Verification email sent (demo mode)",
  }),

  getProjects: async (params) => {
    const list = state.members
      .filter((m) => m.user._id === state.currentUser._id)
      .map((m) => {
        const proj = state.projects.find((p) => p._id === m.project);
        const count = state.members.filter((x) => x.project === m.project).length;
        return {
          project: { ...proj, members: count },
          role: m.role,
        };
      });
    return paginateList(list, params);
  },

  createProject: async ({ name, description }) => {
    const project = {
      _id: nextId("p"),
      name,
      description: description || "",
      createdBy: state.currentUser,
      createdAt: new Date().toISOString(),
    };
    state.projects.unshift(project);
    state.members.push({
      project: project._id,
      user: state.currentUser,
      role: "admin",
      createdAt: new Date().toISOString(),
    });
    return { data: project };
  },

  updateProject: async (projectId, { name, description }) => {
    const proj = state.projects.find((p) => p._id === projectId);
    if (!proj) throw new Error("Project not found");
    if (name !== undefined) proj.name = name;
    if (description !== undefined) proj.description = description;
    return { data: { ...proj } };
  },

  deleteProject: async (projectId) => {
    state.projects = state.projects.filter((p) => p._id !== projectId);
    state.members = state.members.filter((m) => m.project !== projectId);
    const taskIds = state.tasks
      .filter((t) => t.project === projectId)
      .map((t) => t._id);
    state.tasks = state.tasks.filter((t) => t.project !== projectId);
    state.subtasks = state.subtasks.filter((st) => !taskIds.includes(st.task));
    state.notes = state.notes.filter((n) => n.project !== projectId);
    return { data: {} };
  },

  getMembers: async (projectId, params) =>
    paginateList(
      state.members.filter((m) => m.project === projectId),
      params
    ),

  addMember: async (projectId, { email, role }) => {
    const normalizedEmail = email.trim().toLowerCase();
    let user = state.users.find(
      (u) => u.email.toLowerCase() === normalizedEmail
    );
    if (!user) {
      const handle = normalizedEmail.split("@")[0];
      user = {
        _id: nextId("u"),
        username: handle,
        fullName: handle.charAt(0).toUpperCase() + handle.slice(1),
        email: normalizedEmail,
        isEmailVerified: true,
      };
      state.users.push(user);
    }
    const existing = state.members.find(
      (m) => m.project === projectId && m.user._id === user._id
    );
    if (existing) {
      const err = new Error(
        "User is already a member of this project. Use the role dropdown to change their role."
      );
      err.status = 409;
      throw err;
    }
    const entry = {
      project: projectId,
      user,
      role,
      createdAt: new Date().toISOString(),
    };
    state.members.push(entry);
    return { data: entry };
  },

  updateMemberRole: async (projectId, userId, { newRole }) => {
    const entry = state.members.find(
      (m) => m.project === projectId && m.user._id === userId
    );
    if (!entry) throw new Error("Member not found");
    if (entry.role === "admin" && newRole !== "admin") {
      const adminCount = state.members.filter(
        (m) => m.project === projectId && m.role === "admin"
      ).length;
      if (adminCount <= 1) {
        const err = new Error("Cannot demote the last remaining project admin");
        err.status = 400;
        throw err;
      }
    }
    entry.role = newRole;
    return { data: entry };
  },

  removeMember: async (projectId, userId) => {
    const entry = state.members.find(
      (m) => m.project === projectId && m.user._id === userId
    );
    if (!entry) throw new Error("Member not found");
    if (entry.role === "admin") {
      const adminCount = state.members.filter(
        (m) => m.project === projectId && m.role === "admin"
      ).length;
      if (adminCount <= 1) {
        const err = new Error("Cannot remove the last remaining project admin");
        err.status = 400;
        throw err;
      }
    }
    state.members = state.members.filter(
      (m) => !(m.project === projectId && m.user._id === userId)
    );
    state.tasks = state.tasks.map((t) =>
      t.project === projectId && t.assignedTo?._id === userId
        ? { ...t, assignedTo: undefined }
        : t
    );
    return { data: {} };
  },

  getTasks: async (projectId, params) =>
    paginateList(
      state.tasks.filter((t) => t.project === projectId),
      params
    ),

  getTaskById: async (projectId, taskId) => {
    const task = state.tasks.find(
      (t) => t.project === projectId && t._id === taskId
    );
    if (!task) throw new Error("Task not found");
    const subtasks = state.subtasks.filter((st) => st.task === taskId);
    return { data: { ...task, subtasks } };
  },

  createTask: async (projectId, formData) => {
    const title = formData.get("title");
    const description = formData.get("description") || "";
    const status = formData.get("status") || "todo";
    const assignedToId = formData.get("assignedTo");
    const files = formData.getAll("attachments") || [];

    const assignedTo = assignedToId
      ? state.members.find((m) => m.user._id === assignedToId)?.user
      : undefined;

    const ALLOWED_DEMO_MIMES = new Set([
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "application/pdf",
      "text/plain",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ]);
    const MAX_DEMO_FILE_SIZE = 5 * 1024 * 1024;
    const validFiles = files.filter((f) => f && f.name);
    for (const f of validFiles) {
      if (!ALLOWED_DEMO_MIMES.has(f.type)) {
        throw new Error(`Unsupported file type: ${f.type || "unknown"}`);
      }
      if ((f.size || 0) > MAX_DEMO_FILE_SIZE) {
        throw new Error(`File "${f.name}" exceeds the 5 MB limit`);
      }
    }

    const attachments = validFiles.map((f) => ({
      url: URL.createObjectURL(f),
      mimetype: f.type,
      size: f.size || 0,
    }));

    const task = {
      _id: nextId("t"),
      project: projectId,
      title,
      description,
      status,
      assignedTo,
      assignedBy: state.currentUser,
      attachments,
      createdAt: new Date().toISOString(),
    };
    state.tasks.unshift(task);
    return { data: task };
  },

  updateTask: async (projectId, taskId, formData) => {
    const task = state.tasks.find(
      (t) => t.project === projectId && t._id === taskId
    );
    if (!task) throw new Error("Task not found");

    const title = formData.get("title");
    const description = formData.get("description");
    const status = formData.get("status");
    const assignedToId = formData.get("assignedTo");
    const files = formData.getAll("attachments") || [];

    if (title !== null) task.title = title;
    if (description !== null) task.description = description;
    if (status !== null) task.status = status;
    if (assignedToId !== null) {
      task.assignedTo = assignedToId
        ? state.members.find((m) => m.user._id === assignedToId)?.user
        : undefined;
    }

    const ALLOWED_DEMO_MIMES = new Set([
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "application/pdf",
      "text/plain",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ]);
    const MAX_DEMO_FILE_SIZE = 5 * 1024 * 1024;
    const validFiles = files.filter((f) => f && f.name);
    for (const f of validFiles) {
      if (!ALLOWED_DEMO_MIMES.has(f.type)) {
        throw new Error(`Unsupported file type: ${f.type || "unknown"}`);
      }
      if ((f.size || 0) > MAX_DEMO_FILE_SIZE) {
        throw new Error(`File "${f.name}" exceeds the 5 MB limit`);
      }
    }

    const newFiles = validFiles.map((f) => ({
      url: URL.createObjectURL(f),
      mimetype: f.type,
      size: f.size || 0,
    }));
    if (newFiles.length) task.attachments.push(...newFiles);

    return { data: { ...task } };
  },

  deleteTask: async (projectId, taskId) => {
    state.tasks = state.tasks.filter(
      (t) => !(t.project === projectId && t._id === taskId)
    );
    state.subtasks = state.subtasks.filter((st) => st.task !== taskId);
    return { data: {} };
  },

  createSubTask: async (projectId, taskId, { title }) => {
    const st = {
      _id: nextId("st"),
      task: taskId,
      title,
      isCompleted: false,
      createdBy: state.currentUser,
    };
    state.subtasks.push(st);
    return { data: st };
  },

  updateSubTask: async (projectId, subTaskId, payload) => {
    const st = state.subtasks.find((s) => s._id === subTaskId);
    if (!st) throw new Error("Subtask not found");
    if (payload.title !== undefined) st.title = payload.title;
    if (payload.isCompleted !== undefined) st.isCompleted = payload.isCompleted;
    return { data: { ...st } };
  },

  deleteSubTask: async (projectId, subTaskId) => {
    state.subtasks = state.subtasks.filter((s) => s._id !== subTaskId);
    return { data: {} };
  },

  updateWorkflow: async (projectId, { workflowColumns }) => {
    const project = state.projects.find((p) => p._id === projectId);
    if (!project) throw new Error("Project not found");
    project.workflowColumns = workflowColumns;
    return { data: { ...project } };
  },

  updateLabels: async (projectId, { labels }) => {
    const project = state.projects.find((p) => p._id === projectId);
    if (!project) throw new Error("Project not found");
    project.labels = labels;
    return { data: { ...project } };
  },

  getProjectSummary: async (projectId) => {
    const tasks = state.tasks.filter((t) => t.project === projectId);
    return { data: { totalIssues: tasks.length } };
  },

  getProjectActivity: async () => ({ data: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } }),

  reorderTask: async (projectId, taskId, { status, rank }) => {
    const task = state.tasks.find((t) => t.project === projectId && t._id === taskId);
    if (!task) throw new Error("Task not found");
    if (status) task.status = status;
    if (typeof rank === "number") task.rank = rank;
    return { data: { ...task } };
  },

  deleteTaskAttachment: async (projectId, taskId, filename) => {
    const task = state.tasks.find((t) => t.project === projectId && t._id === taskId);
    if (!task) throw new Error("Task not found");
    task.attachments = (task.attachments || []).filter((a) => !String(a.url).endsWith(filename));
    return { data: { ...task } };
  },

  watchTask: async (projectId, taskId) => {
    const task = state.tasks.find((t) => t.project === projectId && t._id === taskId);
    if (!task) throw new Error("Task not found");
    const watchers = task.watchers || [];
    if (!watchers.some((w) => (w._id || w) === state.currentUser._id)) {
      task.watchers = [...watchers, state.currentUser];
    }
    return { data: { watchers: task.watchers } };
  },

  unwatchTask: async (projectId, taskId) => {
    const task = state.tasks.find((t) => t.project === projectId && t._id === taskId);
    if (!task) throw new Error("Task not found");
    task.watchers = (task.watchers || []).filter((w) => (w._id || w) !== state.currentUser._id);
    return { data: { watchers: task.watchers } };
  },

  getComments: async (projectId, taskId, params) =>
    paginateList(
      state.comments.filter((c) => c.task === taskId),
      params
    ),
  createComment: async (projectId, taskId, { body }) => {
    const c = {
      _id: nextId("c"),
      task: taskId,
      project: projectId,
      author: state.currentUser,
      body,
      createdAt: new Date().toISOString(),
    };
    state.comments.unshift(c);
    return { data: c };
  },
  updateComment: async (projectId, taskId, commentId, { body }) => {
    const c = state.comments.find((item) => item._id === commentId);
    if (!c) throw new Error("Comment not found");
    c.body = body;
    c.editedAt = new Date().toISOString();
    return { data: { ...c } };
  },
  deleteComment: async (projectId, taskId, commentId) => {
    state.comments = state.comments.filter((c) => c._id !== commentId);
    return { data: {} };
  },
  getTaskActivity: async () => ({ data: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } }),
  addIssueLink: async (projectId, taskId, { targetTaskId, linkType }) => ({
    data: { _id: nextId("lnk"), sourceTask: taskId, targetTask: targetTaskId, linkType },
  }),
  deleteIssueLink: async () => ({ data: {} }),

  // M2 Demo Engine
  getSprints: async (projectId) => ({
    data: state.sprints.filter((s) => s.project === projectId),
  }),
  createSprint: async (projectId, body) => {
    const sp = {
      _id: nextId("sp"),
      project: projectId,
      status: "planned",
      committedPoints: 0,
      completedPoints: 0,
      ...body,
    };
    state.sprints.push(sp);
    return { data: sp };
  },
  updateSprint: async (projectId, sprintId, body) => {
    const sp = state.sprints.find((s) => s._id === sprintId && s.project === projectId);
    if (!sp) throw new Error("Sprint not found");
    Object.assign(sp, body);
    return { data: { ...sp } };
  },
  deleteSprint: async (projectId, sprintId) => {
    state.sprints = state.sprints.filter((s) => s._id !== sprintId);
    for (const t of state.tasks) {
      if (t.sprint === sprintId) t.sprint = null;
    }
    return { data: {} };
  },
  startSprint: async (projectId, sprintId, body) => {
    const sp = state.sprints.find((s) => s._id === sprintId && s.project === projectId);
    if (!sp) throw new Error("Sprint not found");
    Object.assign(sp, body, { status: "active" });
    return { data: { ...sp } };
  },
  completeSprint: async (projectId, sprintId, { moveIncompleteToSprintId } = {}) => {
    const sp = state.sprints.find((s) => s._id === sprintId && s.project === projectId);
    if (!sp) throw new Error("Sprint not found");
    sp.status = "completed";
    sp.completedAt = new Date().toISOString();
    for (const t of state.tasks) {
      if (t.sprint === sprintId && t.status !== "done") {
        t.sprint = moveIncompleteToSprintId || null;
      }
    }
    return { data: { ...sp } };
  },
  getSprintMetrics: async () => ({ data: {} }),
  getWorklogs: async (projectId, taskId) => ({
    data: state.worklogs.filter((w) => w.task === taskId),
  }),
  createWorklog: async (projectId, taskId, body) => {
    const wl = {
      _id: nextId("wl"),
      task: taskId,
      project: projectId,
      author: state.currentUser,
      startedAt: new Date().toISOString(),
      ...body,
    };
    state.worklogs.unshift(wl);
    const t = state.tasks.find((item) => item._id === taskId);
    if (t) t.timeSpentMinutes = (t.timeSpentMinutes || 0) + (body.timeSpentMinutes || 0);
    return { data: wl };
  },
  deleteWorklog: async (projectId, taskId, worklogId) => {
    const wl = state.worklogs.find((w) => w._id === worklogId);
    state.worklogs = state.worklogs.filter((w) => w._id !== worklogId);
    const t = state.tasks.find((item) => item._id === taskId);
    if (t && wl) {
      t.timeSpentMinutes = Math.max(0, (t.timeSpentMinutes || 0) - (wl.timeSpentMinutes || 0));
    }
    return { data: {} };
  },
  bulkUpdateTasks: async (projectId, { taskIds = [], action, updates = {} }) => {
    if (action === "delete") {
      state.tasks = state.tasks.filter((t) => !taskIds.includes(t._id));
      return { data: { deletedCount: taskIds.length } };
    }
    for (const t of state.tasks) {
      if (taskIds.includes(t._id)) {
        if (updates.status) t.status = updates.status;
        if (updates.sprint !== undefined) t.sprint = updates.sprint;
        if (updates.addLabel) {
          t.labels = Array.from(new Set([...(t.labels || []), updates.addLabel]));
        }
      }
    }
    return { data: { updatedCount: taskIds.length } };
  },
  getComponents: async (projectId) => ({
    data: state.components.filter((c) => c.project === projectId),
  }),
  createComponent: async (projectId, body) => {
    const c = { _id: nextId("comp"), project: projectId, ...body };
    state.components.push(c);
    return { data: c };
  },
  updateComponent: async (projectId, componentId, body) => {
    const c = state.components.find((item) => item._id === componentId);
    if (!c) throw new Error("Component not found");
    Object.assign(c, body);
    return { data: { ...c } };
  },
  deleteComponent: async (projectId, componentId) => {
    state.components = state.components.filter((c) => c._id !== componentId);
    return { data: {} };
  },
  getVersions: async (projectId) => ({
    data: state.versions.filter((v) => v.project === projectId),
  }),
  createVersion: async (projectId, body) => {
    const v = { _id: nextId("ver"), project: projectId, status: "unreleased", ...body };
    state.versions.push(v);
    return { data: v };
  },
  updateVersion: async (projectId, versionId, body) => {
    const v = state.versions.find((item) => item._id === versionId);
    if (!v) throw new Error("Version not found");
    Object.assign(v, body);
    return { data: { ...v } };
  },
  releaseVersion: async (projectId, versionId) => {
    const v = state.versions.find((item) => item._id === versionId);
    if (!v) throw new Error("Version not found");
    v.status = "released";
    v.releasedAt = new Date().toISOString();
    return { data: { ...v } };
  },
  deleteVersion: async (projectId, versionId) => {
    state.versions = state.versions.filter((v) => v._id !== versionId);
    return { data: {} };
  },
  searchIssues: async (params = {}) => {
    let list = [...state.tasks];
    if (params.projectId) {
      list = list.filter((t) => t.project === params.projectId);
    }
    if (params.search) {
      const q = params.search.toLowerCase();
      list = list.filter(
        (t) =>
          t.title?.toLowerCase().includes(q) ||
          t.issueKey?.toLowerCase().includes(q)
      );
    }
    if (params.issueType) {
      list = list.filter((t) => (t.issueType || "task") === params.issueType);
    }
    if (params.priority) {
      list = list.filter((t) => (t.priority || "medium") === params.priority);
    }
    if (params.jql) {
      const jql = params.jql.toLowerCase();
      if (jql.includes("invalid") || jql.includes("$where")) {
        throw new Error("Invalid JQL syntax");
      }
      if (jql.includes("type = bug")) {
        list = list.filter((t) => t.issueType === "bug");
      }
      if (jql.includes("status != done")) {
        list = list.filter((t) => t.status !== "done");
      }
      if (jql.includes("assignee = currentuser()")) {
        list = list.filter((t) => t.assignedTo?._id === state.currentUser._id);
      }
      if (jql.includes("reporter = currentuser()")) {
        list = list.filter((t) => t.reporter?._id === state.currentUser._id);
      }
    }
    return paginateList(list, params);
  },
  getFilters: async (params = {}) => ({
    data: params.project
      ? state.filters.filter((f) => !f.project || f.project === params.project)
      : state.filters,
  }),
  createFilter: async (body) => {
    const f = { _id: nextId("flt"), ...body };
    state.filters.push(f);
    return { data: f };
  },
  updateFilter: async (filterId, body) => {
    const f = state.filters.find((item) => item._id === filterId);
    if (!f) throw new Error("Filter not found");
    Object.assign(f, body);
    return { data: { ...f } };
  },
  deleteFilter: async (filterId) => {
    state.filters = state.filters.filter((f) => f._id !== filterId);
    return { data: {} };
  },

  // M3 Demo Engine: Notifications, Your Work & Reports
  getNotifications: async () => ({
    data: {
      notifications: state.notifications,
      unreadCount: state.notifications.filter((n) => !n.isRead).length,
    },
  }),
  markNotificationRead: async (notificationId) => {
    const n = state.notifications.find((item) => item._id === notificationId);
    if (n) n.isRead = true;
    return { data: n || {} };
  },
  markAllNotificationsRead: async () => {
    for (const n of state.notifications) n.isRead = true;
    return { data: {} };
  },
  getYourWork: async () => ({
    data: {
      assignedToMe: state.tasks.filter(
        (t) => t.assignedTo?._id === state.currentUser._id
      ),
      reportedByMe: state.tasks.filter(
        (t) => t.reporter?._id === state.currentUser._id
      ),
      watching: state.tasks.filter((t) =>
        (t.watchers || []).some((w) => (w._id || w) === state.currentUser._id)
      ),
      recentProjects: state.projects,
    },
  }),
  getBurndownReport: async (projectId, sprintId) => {
    const sp = state.sprints.find((s) => s._id === sprintId) || state.sprints[1];
    return {
      data: {
        sprint: sp,
        series: [
          { date: "2026-12-04", idealRemaining: 8, actualRemaining: 8 },
          { date: "2026-12-08", idealRemaining: 6, actualRemaining: 8 },
          { date: "2026-12-12", idealRemaining: 4, actualRemaining: 3 },
          { date: "2026-12-18", idealRemaining: 0, actualRemaining: 3 },
        ],
      },
    };
  },
  getVelocityReport: async (projectId) => ({
    data: state.sprints
      .filter((s) => s.project === projectId && s.status === "completed")
      .map((s) => ({
        sprintId: s._id,
        name: s.name,
        committedPoints: s.committedPoints || 0,
        completedPoints: s.completedPoints || 0,
      })),
  }),
  getCumulativeReport: async (projectId) => {
    const pTasks = state.tasks.filter((t) => t.project === projectId);
    const todo = pTasks.filter((t) => t.status === "todo").length;
    const in_progress = pTasks.filter((t) => t.status === "in_progress").length;
    const done = pTasks.filter((t) => t.status === "done").length;
    return {
      data: [{ date: "Today", todo, in_progress, done }],
    };
  },

  getNotes: async (projectId, params) =>
    paginateList(
      state.notes.filter((n) => n.project === projectId),
      params
    ),

  createNote: async (projectId, { content }) => {
    const note = {
      _id: nextId("n"),
      project: projectId,
      content,
      createdBy: state.currentUser,
      createdAt: new Date().toISOString(),
    };
    state.notes.unshift(note);
    return { data: note };
  },

  updateNote: async (projectId, noteId, { content }) => {
    const note = state.notes.find(
      (n) => n.project === projectId && n._id === noteId
    );
    if (!note) throw new Error("Note not found");
    note.content = content;
    return { data: { ...note } };
  },

  deleteNote: async (projectId, noteId) => {
    state.notes = state.notes.filter(
      (n) => !(n.project === projectId && n._id === noteId)
    );
    return { data: {} };
  },
};
