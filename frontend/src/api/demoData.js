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

function createInitialDemoState() {
  return {
    currentUser: { ...DEMO_USERS[0] },
    projects: [
      {
        _id: "p_1",
        name: "Core Platform v2",
        description:
          "API authentication hardening, permission audit, and workspace release milestones.",
        createdBy: DEMO_USERS[0],
        createdAt: "2026-11-18T09:00:00.000Z",
      },
      {
        _id: "p_2",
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
        _id: "t_1",
        project: "p_1",
        title: "Implement refresh token rotation on auth routes",
        description:
          "Ensure expired access tokens rotate cleanly using httpOnly cookies and reject reused refresh tokens.",
        status: "done",
        assignedTo: DEMO_USERS[0],
        assignedBy: DEMO_USERS[0],
        attachments: [
          {
            url: "#demo-auth-flow.pdf",
            mimetype: "application/pdf",
            size: 248320,
          },
        ],
        createdAt: "2026-12-04T10:15:00.000Z",
      },
      {
        _id: "t_2",
        project: "p_1",
        title: "Verify role-based guards for notes and subtasks",
        description:
          "Confirm Members can toggle subtask completion without editing subtask titles or creating project notes.",
        status: "in_progress",
        assignedTo: DEMO_USERS[1],
        assignedBy: DEMO_USERS[0],
        attachments: [
          {
            url: "#demo-rbac-matrix.png",
            mimetype: "image/png",
            size: 142800,
          },
        ],
        createdAt: "2026-12-09T14:40:00.000Z",
      },
      {
        _id: "t_3",
        project: "p_1",
        title: "Configure Multer file size and MIME type limits",
        description:
          "Restrict uploads to images, PDFs, and office docs up to 5 MB per attachment in public/images.",
        status: "todo",
        assignedTo: DEMO_USERS[2],
        assignedBy: DEMO_USERS[1],
        attachments: [],
        createdAt: "2026-12-12T09:10:00.000Z",
      },
      {
        _id: "t_4",
        project: "p_2",
        title: "Audit color contrast on warm paper surfaces",
        description:
          "Verify all status badges and secondary text pass WCAG AA 4.5:1 contrast ratios.",
        status: "in_progress",
        assignedTo: DEMO_USERS[2],
        assignedBy: DEMO_USERS[0],
        attachments: [],
        createdAt: "2026-12-11T16:00:00.000Z",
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

  getProjects: async () => {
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
    return { data: list };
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

  getMembers: async (projectId) => ({
    data: state.members.filter((m) => m.project === projectId),
  }),

  addMember: async (projectId, { email, role }) => {
    let user = DEMO_USERS.find(
      (u) => u.email.toLowerCase() === email.toLowerCase()
    );
    if (!user) {
      const handle = email.split("@")[0].toLowerCase();
      user = {
        _id: nextId("u"),
        username: handle,
        fullName: handle.charAt(0).toUpperCase() + handle.slice(1),
        email: email.toLowerCase(),
        isEmailVerified: true,
      };
      DEMO_USERS.push(user);
    }
    const existing = state.members.find(
      (m) => m.project === projectId && m.user._id === user._id
    );
    if (existing) {
      existing.role = role;
      return { data: existing };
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
    entry.role = newRole;
    return { data: entry };
  },

  removeMember: async (projectId, userId) => {
    state.members = state.members.filter(
      (m) => !(m.project === projectId && m.user._id === userId)
    );
    return { data: {} };
  },

  getTasks: async (projectId) => ({
    data: state.tasks.filter((t) => t.project === projectId),
  }),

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

    const attachments = files
      .filter((f) => f && f.name)
      .map((f) => ({
        url: URL.createObjectURL(f),
        mimetype: f.type || "application/octet-stream",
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

    const newFiles = files
      .filter((f) => f && f.name)
      .map((f) => ({
        url: URL.createObjectURL(f),
        mimetype: f.type || "application/octet-stream",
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

  getNotes: async (projectId) => ({
    data: state.notes.filter((n) => n.project === projectId),
  }),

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
