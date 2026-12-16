import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { fetchAttachmentBlob } from "../api/client.js";
import {
  canManageSubtaskStructure,
  canManageTasks,
  STATUS_LABELS,
  TASK_STATUS_META,
} from "../utils/constants.js";
import {
  formatDate,
  formatFileSize,
  getFileNameFromUrl,
} from "../utils/format.js";
import {
  CloseIcon,
  ExternalIcon,
  PlusIcon,
  TrashIcon,
} from "./Icons.jsx";

export function TaskDetailDrawer({
  projectId,
  taskId,
  role,
  members,
  onClose,
  onChanged,
}) {
  const { api, notify, isDemo } = useAuth();
  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openingUrl, setOpeningUrl] = useState("");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("todo");
  const [assignedTo, setAssignedTo] = useState("");
  const [savingTask, setSavingTask] = useState(false);

  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [addingSubtask, setAddingSubtask] = useState(false);

  const allowTaskEdit = canManageTasks(role);
  const allowSubtaskCrud = canManageSubtaskStructure(role);

  const loadTask = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getTaskById(projectId, taskId);
      const t = res.data;
      setTask(t);
      setTitle(t.title || "");
      setDescription(t.description || "");
      setStatus(t.status || "todo");
      setAssignedTo(t.assignedTo?._id || "");
    } catch (err) {
      notify(err.message, "error");
      onClose();
    } finally {
      setLoading(false);
    }
  }, [api, projectId, taskId, notify, onClose]);

  useEffect(() => {
    loadTask();
  }, [loadTask]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSaveTask = async (extraFiles = []) => {
    setSavingTask(true);
    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("description", description.trim());
      formData.append("status", status);
      formData.append("assignedTo", assignedTo);
      for (const f of extraFiles) {
        formData.append("attachments", f);
      }
      await api.updateTask(projectId, taskId, formData);
      notify("Task updated", "success");
      await loadTask();
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSavingTask(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!window.confirm("Delete this task and all of its subtasks?")) return;
    try {
      await api.deleteTask(projectId, taskId);
      notify("Task deleted");
      onChanged();
      onClose();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleAddSubtask = async (e) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim()) return;
    setAddingSubtask(true);
    try {
      await api.createSubTask(projectId, taskId, {
        title: newSubtaskTitle.trim(),
      });
      setNewSubtaskTitle("");
      await loadTask();
      notify("Subtask added", "success");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setAddingSubtask(false);
    }
  };

  const handleToggleSubtask = async (subtask) => {
    try {
      await api.updateSubTask(projectId, subtask._id, {
        isCompleted: !subtask.isCompleted,
      });
      await loadTask();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleDeleteSubtask = async (subtaskId) => {
    try {
      await api.deleteSubTask(projectId, subtaskId);
      await loadTask();
      notify("Subtask removed");
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleOpenAttachment = async (file) => {
    const url = file?.url || "";
    if (!url) return;

    if (url.startsWith("blob:")) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }

    if (
      url.startsWith("#") ||
      (isDemo && !url.startsWith("/api/") && !url.startsWith("http"))
    ) {
      notify(
        `Demo preview: ${getFileNameFromUrl(url)} (no file uploaded in offline demo)`,
        "info"
      );
      return;
    }

    setOpeningUrl(url);
    try {
      const blob = await fetchAttachmentBlob(url);
      const objectUrl = URL.createObjectURL(blob);
      const popup = window.open(objectUrl, "_blank", "noopener,noreferrer");
      if (!popup) {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = getFileNameFromUrl(url);
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setTimeout(() => {
        URL.revokeObjectURL?.(objectUrl);
      }, 60_000);
    } catch (err) {
      notify(err.message || "Unable to open attachment", "error");
    } finally {
      setOpeningUrl((prev) => (prev === url ? "" : prev));
    }
  };

  const subtasks = task?.subtasks || [];
  const completedCount = subtasks.filter((s) => s.isCompleted).length;

  return (
    <div
      className="drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer-panel" role="dialog" aria-modal="true">
        <div className="drawer-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {task && (
              <span className={`status-pill ${task.status}`}>
                <span className={`status-dot ${task.status}`} />
                {STATUS_LABELS[task.status] || task.status}
              </span>
            )}
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 11.5,
                color: "var(--ink-muted)",
              }}
            >
              {task ? formatDate(task.createdAt) : ""}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {allowTaskEdit && (
              <button
                type="button"
                className="btn-icon"
                onClick={handleDeleteTask}
                title="Delete task"
                style={{ color: "var(--danger)" }}
              >
                <TrashIcon />
              </button>
            )}
            <button
              type="button"
              className="btn-icon"
              onClick={onClose}
              aria-label="Close drawer"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {loading || !task ? (
            <div style={{ color: "var(--ink-muted)", padding: 20 }}>
              Loading task details...
            </div>
          ) : (
            <>
              {allowTaskEdit ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div className="field">
                    <label className="field-label" htmlFor="edit-task-title">
                      Title
                    </label>
                    <input
                      id="edit-task-title"
                      className="input"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 12,
                    }}
                  >
                    <div className="field">
                      <label className="field-label" htmlFor="edit-task-status">
                        Status
                      </label>
                      <select
                        id="edit-task-status"
                        className="select"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                      >
                        {TASK_STATUS_META.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label
                        className="field-label"
                        htmlFor="edit-task-assignee"
                      >
                        Assignee
                      </label>
                      <select
                        id="edit-task-assignee"
                        className="select"
                        value={assignedTo}
                        onChange={(e) => setAssignedTo(e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {members.map((m) => (
                          <option key={m.user._id} value={m.user._id}>
                            {m.user.fullName || m.user.username}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="edit-task-desc">
                      Description
                    </label>
                    <textarea
                      id="edit-task-desc"
                      className="textarea"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>

                  <div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleSaveTask([])}
                      disabled={savingTask}
                    >
                      {savingTask ? "Saving..." : "Save task changes"}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <h2 style={{ margin: "0 0 8px", fontSize: 19 }}>
                    {task.title}
                  </h2>
                  <p
                    style={{
                      margin: "0 0 12px",
                      color: "var(--ink-secondary)",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {task.description || "No description provided."}
                  </p>
                  <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                    Assigned to:{" "}
                    <strong style={{ color: "var(--ink-primary)" }}>
                      {task.assignedTo?.fullName ||
                        task.assignedTo?.username ||
                        "Unassigned"}
                    </strong>
                  </div>
                </div>
              )}

              {/* Subtasks */}
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 10,
                  }}
                >
                  <div className="drawer-section-title" style={{ margin: 0 }}>
                    Subtasks
                  </div>
                  <span
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: 11.5,
                      color: "var(--ink-muted)",
                    }}
                  >
                    {completedCount}/{subtasks.length} done
                  </span>
                </div>

                <div className="subtask-list">
                  {subtasks.length === 0 ? (
                    <div
                      style={{
                        fontSize: 13,
                        color: "var(--ink-muted)",
                        padding: "6px 0",
                      }}
                    >
                      No subtasks yet.
                    </div>
                  ) : (
                    subtasks.map((st) => (
                      <div key={st._id} className="subtask-row">
                        <label className="subtask-left">
                          <input
                            type="checkbox"
                            className="subtask-checkbox"
                            checked={Boolean(st.isCompleted)}
                            onChange={() => handleToggleSubtask(st)}
                          />
                          <span
                            className={`subtask-title ${
                              st.isCompleted ? "done" : ""
                            }`}
                          >
                            {st.title}
                          </span>
                        </label>
                        {allowSubtaskCrud && (
                          <button
                            type="button"
                            className="btn-icon"
                            style={{ width: 26, height: 26 }}
                            onClick={() => handleDeleteSubtask(st._id)}
                            aria-label="Delete subtask"
                          >
                            <TrashIcon size={13} />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {allowSubtaskCrud && (
                  <form
                    onSubmit={handleAddSubtask}
                    style={{ display: "flex", gap: 8, marginTop: 10 }}
                  >
                    <input
                      className="input"
                      style={{ height: 34, fontSize: 13 }}
                      placeholder="Add a subtask..."
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn btn-secondary btn-sm"
                      style={{ height: 34 }}
                      disabled={addingSubtask}
                    >
                      <PlusIcon size={13} /> Add
                    </button>
                  </form>
                )}
              </div>

              {/* Attachments */}
              <div>
                <div className="drawer-section-title">
                  Attachments ({task.attachments?.length || 0})
                </div>

                <div
                  style={{ display: "flex", flexDirection: "column", gap: 8 }}
                >
                  {(task.attachments || []).length === 0 ? (
                    <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                      No files attached to this task.
                    </div>
                  ) : (
                    task.attachments.map((file, idx) => (
                      <div key={`${file.url}-${idx}`} className="attachment-item">
                        <div className="attachment-meta">
                          <div className="attachment-name">
                            {getFileNameFromUrl(file.url)}
                          </div>
                          <div className="attachment-sub">
                            {file.mimetype} · {formatFileSize(file.size)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleOpenAttachment(file)}
                          disabled={openingUrl === file.url}
                        >
                          Open <ExternalIcon />
                        </button>
                      </div>
                    ))
                  )}

                  {allowTaskEdit && (
                    <label className="dropzone" style={{ marginTop: 4 }}>
                      <input
                        type="file"
                        multiple
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const picked = Array.from(e.target.files || []);
                          if (picked.length > 0) handleSaveTask(picked);
                          e.target.value = "";
                        }}
                      />
                      Upload additional attachments
                    </label>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
