import { apiRequest } from "./client.js";
import { demoApi } from "./demoData.js";

function buildQueryString(params = {}) {
  const search = new URLSearchParams();
  if (params?.page !== undefined && params?.page !== null) {
    search.set("page", String(params.page));
  }
  if (params?.limit !== undefined && params?.limit !== null) {
    search.set("limit", String(params.limit));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export function createApi(isDemo = false) {
  if (isDemo) return demoApi;

  return {
    // Health
    healthCheck: () => apiRequest("/healthcheck/"),

    // Auth
    register: (body) => apiRequest("/auth/register", { method: "POST", body }),
    login: (body) => apiRequest("/auth/login", { method: "POST", body }),
    logout: () => apiRequest("/auth/logout", { method: "POST" }),
    getCurrentUser: () => apiRequest("/auth/current-user"),
    changePassword: (body) =>
      apiRequest("/auth/change-password", { method: "POST", body }),
    verifyEmail: (token) =>
      apiRequest(`/auth/verify-email/${encodeURIComponent(token)}`),
    forgotPassword: (body) =>
      apiRequest("/auth/forgot-password", { method: "POST", body }),
    resetPassword: (token, body) =>
      apiRequest(`/auth/reset-password/${encodeURIComponent(token)}`, {
        method: "POST",
        body,
      }),
    resendVerification: (body) =>
      apiRequest("/auth/resend-email-verification", {
        method: "POST",
        ...(body ? { body } : {}),
      }),

    // Projects
    getProjects: (params) => apiRequest(`/projects/${buildQueryString(params)}`),
    createProject: (body) => apiRequest("/projects/", { method: "POST", body }),
    getProjectById: (projectId) => apiRequest(`/projects/${projectId}`),
    updateProject: (projectId, body) =>
      apiRequest(`/projects/${projectId}`, { method: "PUT", body }),
    deleteProject: (projectId) =>
      apiRequest(`/projects/${projectId}`, { method: "DELETE" }),
    updateWorkflow: (projectId, body) =>
      apiRequest(`/projects/${projectId}/workflow`, { method: "PUT", body }),
    updateLabels: (projectId, body) =>
      apiRequest(`/projects/${projectId}/labels`, { method: "PUT", body }),
    getProjectSummary: (projectId) =>
      apiRequest(`/projects/${projectId}/summary`),
    getProjectActivity: (projectId, params) =>
      apiRequest(`/projects/${projectId}/activity${buildQueryString(params)}`),

    // Members
    getMembers: (projectId, params) =>
      apiRequest(`/projects/${projectId}/members${buildQueryString(params)}`),
    addMember: (projectId, body) =>
      apiRequest(`/projects/${projectId}/members`, { method: "POST", body }),
    updateMemberRole: (projectId, userId, body) =>
      apiRequest(`/projects/${projectId}/members/${userId}`, {
        method: "PUT",
        body,
      }),
    removeMember: (projectId, userId) =>
      apiRequest(`/projects/${projectId}/members/${userId}`, {
        method: "DELETE",
      }),

    // Tasks & Subtasks
    getTasks: (projectId, params) =>
      apiRequest(`/tasks/${projectId}${buildQueryString(params)}`),
    createTask: (projectId, formData) =>
      apiRequest(`/tasks/${projectId}`, {
        method: "POST",
        body: formData,
        isFormData: true,
      }),
    getTaskById: (projectId, taskId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}`),
    updateTask: (projectId, taskId, formData) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}`, {
        method: "PUT",
        body: formData,
        isFormData: true,
      }),
    deleteTask: (projectId, taskId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}`, { method: "DELETE" }),
    createSubTask: (projectId, taskId, body) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/subtasks`, {
        method: "POST",
        body,
      }),
    updateSubTask: (projectId, subTaskId, body) =>
      apiRequest(`/tasks/${projectId}/st/${subTaskId}`, {
        method: "PUT",
        body,
      }),
    deleteSubTask: (projectId, subTaskId) =>
      apiRequest(`/tasks/${projectId}/st/${subTaskId}`, { method: "DELETE" }),
    reorderTask: (projectId, taskId, body) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/reorder`, {
        method: "PUT",
        body,
      }),
    deleteTaskAttachment: (projectId, taskId, filename) =>
      apiRequest(
        `/tasks/${projectId}/t/${taskId}/attachments/${encodeURIComponent(filename)}`,
        { method: "DELETE" }
      ),
    watchTask: (projectId, taskId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/watch`, { method: "POST" }),
    unwatchTask: (projectId, taskId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/watch`, { method: "DELETE" }),
    getComments: (projectId, taskId, params) =>
      apiRequest(
        `/tasks/${projectId}/t/${taskId}/comments${buildQueryString(params)}`
      ),
    createComment: (projectId, taskId, body) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/comments`, {
        method: "POST",
        body,
      }),
    updateComment: (projectId, taskId, commentId, body) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/comments/${commentId}`, {
        method: "PUT",
        body,
      }),
    deleteComment: (projectId, taskId, commentId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/comments/${commentId}`, {
        method: "DELETE",
      }),
    getTaskActivity: (projectId, taskId, params) =>
      apiRequest(
        `/tasks/${projectId}/t/${taskId}/activity${buildQueryString(params)}`
      ),
    addIssueLink: (projectId, taskId, body) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/links`, {
        method: "POST",
        body,
      }),
    deleteIssueLink: (projectId, taskId, linkId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/links/${linkId}`, {
        method: "DELETE",
      }),

    // Sprints (M2)
    getSprints: (projectId) => apiRequest(`/sprints/${projectId}`),
    createSprint: (projectId, body) =>
      apiRequest(`/sprints/${projectId}`, { method: "POST", body }),
    updateSprint: (projectId, sprintId, body) =>
      apiRequest(`/sprints/${projectId}/${sprintId}`, { method: "PUT", body }),
    deleteSprint: (projectId, sprintId) =>
      apiRequest(`/sprints/${projectId}/${sprintId}`, { method: "DELETE" }),
    startSprint: (projectId, sprintId, body) =>
      apiRequest(`/sprints/${projectId}/${sprintId}/start`, {
        method: "POST",
        body,
      }),
    completeSprint: (projectId, sprintId, body) =>
      apiRequest(`/sprints/${projectId}/${sprintId}/complete`, {
        method: "POST",
        body,
      }),
    getSprintMetrics: (projectId, sprintId) =>
      apiRequest(`/sprints/${projectId}/${sprintId}/metrics`),

    // Worklogs & Bulk (M2)
    getWorklogs: (projectId, taskId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/worklogs`),
    createWorklog: (projectId, taskId, body) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/worklogs`, {
        method: "POST",
        body,
      }),
    deleteWorklog: (projectId, taskId, worklogId) =>
      apiRequest(`/tasks/${projectId}/t/${taskId}/worklogs/${worklogId}`, {
        method: "DELETE",
      }),
    bulkUpdateTasks: (projectId, body) =>
      apiRequest(`/tasks/${projectId}/bulk`, { method: "POST", body }),

    // Components (M2)
    getComponents: (projectId) =>
      apiRequest(`/projects/${projectId}/components`),
    createComponent: (projectId, body) =>
      apiRequest(`/projects/${projectId}/components`, { method: "POST", body }),
    updateComponent: (projectId, componentId, body) =>
      apiRequest(`/projects/${projectId}/components/${componentId}`, {
        method: "PUT",
        body,
      }),
    deleteComponent: (projectId, componentId) =>
      apiRequest(`/projects/${projectId}/components/${componentId}`, {
        method: "DELETE",
      }),

    // Versions / Releases (M2)
    getVersions: (projectId) => apiRequest(`/projects/${projectId}/versions`),
    createVersion: (projectId, body) =>
      apiRequest(`/projects/${projectId}/versions`, { method: "POST", body }),
    updateVersion: (projectId, versionId, body) =>
      apiRequest(`/projects/${projectId}/versions/${versionId}`, {
        method: "PUT",
        body,
      }),
    releaseVersion: (projectId, versionId, body) =>
      apiRequest(`/projects/${projectId}/versions/${versionId}/release`, {
        method: "POST",
        body,
      }),
    deleteVersion: (projectId, versionId) =>
      apiRequest(`/projects/${projectId}/versions/${versionId}`, {
        method: "DELETE",
      }),

    // Cross-project Search & Saved Filters (M2)
    searchIssues: (params = {}) => {
      const search = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== "") {
          search.set(k, String(v));
        }
      }
      const qs = search.toString();
      return apiRequest(`/issues/search${qs ? `?${qs}` : ""}`);
    },
    getFilters: (params = {}) => {
      const search = new URLSearchParams();
      if (params?.project) search.set("project", String(params.project));
      const qs = search.toString();
      return apiRequest(`/filters${qs ? `?${qs}` : ""}`);
    },
    createFilter: (body) => apiRequest("/filters", { method: "POST", body }),
    updateFilter: (filterId, body) =>
      apiRequest(`/filters/${filterId}`, { method: "PUT", body }),
    deleteFilter: (filterId) =>
      apiRequest(`/filters/${filterId}`, { method: "DELETE" }),

    // Notifications, Your Work & Agile Reports (M3)
    getNotifications: (params) =>
      apiRequest(`/notifications${buildQueryString(params)}`),
    markNotificationRead: (notificationId) =>
      apiRequest(`/notifications/${notificationId}/read`, { method: "PATCH" }),
    markAllNotificationsRead: () =>
      apiRequest("/notifications/mark-all-read", { method: "POST" }),
    getYourWork: () => apiRequest("/issues/your-work"),
    getBurndownReport: (projectId, sprintId) =>
      apiRequest(
        `/projects/${projectId}/reports/burndown${
          sprintId ? `?sprintId=${encodeURIComponent(sprintId)}` : ""
        }`
      ),
    getVelocityReport: (projectId) =>
      apiRequest(`/projects/${projectId}/reports/velocity`),
    getCumulativeReport: (projectId) =>
      apiRequest(`/projects/${projectId}/reports/cumulative`),

    // Notes
    getNotes: (projectId, params) =>
      apiRequest(`/notes/${projectId}${buildQueryString(params)}`),
    getNoteById: (projectId, noteId) =>
      apiRequest(`/notes/${projectId}/n/${noteId}`),
    createNote: (projectId, body) =>
      apiRequest(`/notes/${projectId}`, { method: "POST", body }),
    updateNote: (projectId, noteId, body) =>
      apiRequest(`/notes/${projectId}/n/${noteId}`, { method: "PUT", body }),
    deleteNote: (projectId, noteId) =>
      apiRequest(`/notes/${projectId}/n/${noteId}`, { method: "DELETE" }),
  };
}
