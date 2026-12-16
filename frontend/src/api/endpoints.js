import { apiRequest } from "./client.js";
import { demoApi } from "./demoData.js";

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
    verifyEmail: (token) => apiRequest(`/auth/verify-email/${token}`),
    forgotPassword: (body) =>
      apiRequest("/auth/forgot-password", { method: "POST", body }),
    resetPassword: (token, body) =>
      apiRequest(`/auth/reset-password/${token}`, { method: "POST", body }),
    resendVerification: (body) =>
      apiRequest("/auth/resend-email-verification", {
        method: "POST",
        ...(body ? { body } : {}),
      }),

    // Projects
    getProjects: () => apiRequest("/projects/"),
    createProject: (body) => apiRequest("/projects/", { method: "POST", body }),
    getProjectById: (projectId) => apiRequest(`/projects/${projectId}`),
    updateProject: (projectId, body) =>
      apiRequest(`/projects/${projectId}`, { method: "PUT", body }),
    deleteProject: (projectId) =>
      apiRequest(`/projects/${projectId}`, { method: "DELETE" }),

    // Members
    getMembers: (projectId) => apiRequest(`/projects/${projectId}/members`),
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
    getTasks: (projectId) => apiRequest(`/tasks/${projectId}`),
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

    // Notes
    getNotes: (projectId) => apiRequest(`/notes/${projectId}`),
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
