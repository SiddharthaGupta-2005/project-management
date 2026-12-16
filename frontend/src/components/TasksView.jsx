import React, { useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  canManageTasks,
  STATUS_LABELS,
  TASK_STATUS_META,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import {
  BoardIcon,
  ListIcon,
  PaperclipIcon,
  PlusIcon,
  SearchIcon,
} from "./Icons.jsx";
import { Modal } from "./Modal.jsx";
import { TaskDetailDrawer } from "./TaskDetailDrawer.jsx";

export function TasksView({ projectId, role, tasks, members, onRefresh }) {
  const { api, notify } = useAuth();
  const [viewMode, setViewMode] = useState("board");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  // Create task form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("todo");
  const [assignedTo, setAssignedTo] = useState("");
  const [files, setFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const allowTaskCrud = canManageTasks(role);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q) ||
        t.assignedTo?.fullName?.toLowerCase().includes(q) ||
        t.assignedTo?.username?.toLowerCase().includes(q)
      );
    });
  }, [tasks, search, statusFilter]);

  const handleCreateTask = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      if (description.trim()) formData.append("description", description.trim());
      formData.append("status", status);
      if (assignedTo) formData.append("assignedTo", assignedTo);
      for (const f of files) {
        formData.append("attachments", f);
      }

      await api.createTask(projectId, formData);
      notify("Task created", "success");
      setTitle("");
      setDescription("");
      setStatus("todo");
      setAssignedTo("");
      setFiles([]);
      setShowCreate(false);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <div className="search-box">
            <SearchIcon />
            <input
              className="input"
              placeholder="Search tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            style={{ width: 150, height: 34, fontSize: 13 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            {TASK_STATUS_META.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>

          <div className="segmented" role="group" aria-label="Task view mode">
            <button
              type="button"
              className={`segmented-btn ${viewMode === "board" ? "active" : ""}`}
              onClick={() => setViewMode("board")}
            >
              <BoardIcon /> Board
            </button>
            <button
              type="button"
              className={`segmented-btn ${viewMode === "list" ? "active" : ""}`}
              onClick={() => setViewMode("list")}
            >
              <ListIcon /> List
            </button>
          </div>
        </div>

        {allowTaskCrud && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreate(true)}
          >
            <PlusIcon /> New task
          </button>
        )}
      </div>

      {filteredTasks.length === 0 ? (
        <div className="empty-state">
          <h3>No tasks match this view</h3>
          <p>
            {tasks.length === 0
              ? "Create your first task to organize work and subtasks for this project."
              : "Try clearing your search or status filter."}
          </p>
          {allowTaskCrud && tasks.length === 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowCreate(true)}
            >
              <PlusIcon /> Create task
            </button>
          )}
        </div>
      ) : viewMode === "board" ? (
        <div className="kanban-grid">
          {TASK_STATUS_META.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col.key);
            return (
              <section key={col.key} className="kanban-col">
                <div className="kanban-col-header">
                  <div className="kanban-col-title">
                    <span className={`status-dot ${col.key}`} />
                    <span>{col.label}</span>
                  </div>
                  <span className="project-nav-count">{colTasks.length}</span>
                </div>

                <div className="kanban-cards">
                  {colTasks.map((task) => (
                    <article
                      key={task._id}
                      className="task-card"
                      onClick={() => setSelectedTaskId(task._id)}
                    >
                      <h4 className="task-card-title">{task.title}</h4>
                      {task.description && (
                        <p className="task-card-desc">{task.description}</p>
                      )}
                      <div className="task-card-footer">
                        <div className="task-meta-pills">
                          {/* display-only reference, derived from the task id */}
                          <span className="task-key">
                            TASK-{[...task._id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9000, 0) + 1000}
                          </span>
                          {(task.attachments?.length || 0) > 0 && (
                            <span className="task-meta-pill">
                              <PaperclipIcon /> {task.attachments.length}
                            </span>
                          )}
                          <span>{formatDate(task.createdAt)}</span>
                        </div>
                        {task.assignedTo && (
                          <span
                            className="avatar avatar-sm"
                            title={
                              task.assignedTo.fullName ||
                              task.assignedTo.username
                            }
                          >
                            {getInitials(
                              task.assignedTo.fullName ||
                                task.assignedTo.username
                            )}
                          </span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Status</th>
                <th>Assignee</th>
                <th>Files</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {filteredTasks.map((task) => (
                <tr
                  key={task._id}
                  className="clickable"
                  onClick={() => setSelectedTaskId(task._id)}
                >
                  <td>
                    <div style={{ fontWeight: 600 }}>{task.title}</div>
                    {task.description && (
                      <div
                        style={{
                          fontSize: 12.5,
                          color: "var(--ink-secondary)",
                          maxWidth: 420,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {task.description}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`status-pill ${task.status}`}>
                      <span className={`status-dot ${task.status}`} />
                      {STATUS_LABELS[task.status] || task.status}
                    </span>
                  </td>
                  <td>
                    {task.assignedTo ? (
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <span className="avatar avatar-sm">
                          {getInitials(
                            task.assignedTo.fullName || task.assignedTo.username
                          )}
                        </span>
                        <span>
                          {task.assignedTo.fullName || task.assignedTo.username}
                        </span>
                      </div>
                    ) : (
                      <span style={{ color: "var(--ink-muted)" }}>
                        Unassigned
                      </span>
                    )}
                  </td>
                  <td style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
                    {task.attachments?.length || 0}
                  </td>
                  <td style={{ color: "var(--ink-secondary)", fontSize: 13 }}>
                    {formatDate(task.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showCreate && (
        <Modal
          title="New Task"
          onClose={() => setShowCreate(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="create-task-form"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? "Creating..." : "Create task"}
              </button>
            </>
          }
        >
          <form
            id="create-task-form"
            onSubmit={handleCreateTask}
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <div className="field">
              <label className="field-label" htmlFor="task-title">
                Title
              </label>
              <input
                id="task-title"
                className="input"
                placeholder="e.g. Audit JWT refresh rotation"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="task-desc">
                Description
              </label>
              <textarea
                id="task-desc"
                className="textarea"
                placeholder="Context, acceptance criteria, or links..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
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
                <label className="field-label" htmlFor="task-status">
                  Status
                </label>
                <select
                  id="task-status"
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
                <label className="field-label" htmlFor="task-assignee">
                  Assignee
                </label>
                <select
                  id="task-assignee"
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
              <label className="field-label" htmlFor="task-files">
                Attachments (up to 5 files, 5 MB each)
              </label>
              <label htmlFor="task-files" className="dropzone">
                <input
                  id="task-files"
                  type="file"
                  multiple
                  style={{ display: "none" }}
                  onChange={(e) => setFiles(Array.from(e.target.files || []))}
                />
                {files.length > 0
                  ? `${files.length} file(s) selected: ${files
                      .map((f) => f.name)
                      .join(", ")}`
                  : "Click to attach images, PDFs, or documents"}
              </label>
            </div>
          </form>
        </Modal>
      )}

      {selectedTaskId && (
        <TaskDetailDrawer
          projectId={projectId}
          taskId={selectedTaskId}
          role={role}
          members={members}
          onClose={() => setSelectedTaskId(null)}
          onChanged={onRefresh}
        />
      )}
    </div>
  );
}
