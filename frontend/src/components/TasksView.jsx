import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  canCreateOrEditIssues,
  DEFAULT_WORKFLOW_COLUMNS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_TYPE_LABELS,
  ISSUE_TYPES,
  STATUS_LABELS,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import { BoardView } from "./BoardView.jsx";
import { BoardIcon, ListIcon, PlusIcon, SearchIcon } from "./Icons.jsx";
import { Modal } from "./Modal.jsx";
import { IssueTypeIcon, PriorityIcon } from "./RichIcons.jsx";
import { TaskDetailDrawer } from "./TaskDetailDrawer.jsx";

function getDisplayKey(task) {
  if (task.issueKey) return task.issueKey;
  return `TASK-${[...String(task._id || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9000, 0) + 1000}`;
}

export function TasksView({
  projectId,
  project,
  role,
  tasks,
  sprints = [],
  components = [],
  versions = [],
  members,
  onRefresh,
  pagination,
  loadingMore,
  onLoadMore,
}) {
  const { api, notify } = useAuth();
  const [localTasks, setLocalTasks] = useState(tasks);
  const [viewMode, setViewMode] = useState("board");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [swimlane, setSwimlane] = useState("none");
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  // Create issue form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [issueType, setIssueType] = useState("task");
  const [priority, setPriority] = useState("medium");
  const [status, setStatus] = useState("todo");
  const [assignedTo, setAssignedTo] = useState("");
  const [epicId, setEpicId] = useState("");
  const [storyPoints, setStoryPoints] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [files, setFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLocalTasks(tasks);
  }, [tasks]);

  const workflowColumns = useMemo(() => {
    const cols = project?.workflowColumns;
    if (Array.isArray(cols) && cols.length > 0) {
      return [...cols].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    return DEFAULT_WORKFLOW_COLUMNS;
  }, [project]);

  const columnMap = useMemo(
    () => Object.fromEntries(workflowColumns.map((c) => [c.id, c])),
    [workflowColumns]
  );

  const epics = useMemo(
    () => localTasks.filter((t) => t.issueType === "epic"),
    [localTasks]
  );

  const allowIssueEdit = canCreateOrEditIssues(role);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return localTasks.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (typeFilter !== "all" && (t.issueType || "task") !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.issueKey?.toLowerCase().includes(q) ||
        t.title?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q) ||
        t.assignedTo?.fullName?.toLowerCase().includes(q) ||
        t.assignedTo?.username?.toLowerCase().includes(q)
      );
    });
  }, [localTasks, search, statusFilter, typeFilter]);

  const handleMoveTask = async (
    taskId,
    targetStatus,
    beforeTaskId = null,
    afterTaskId = null
  ) => {
    const existing = localTasks.find((t) => t._id === taskId);
    if (!existing) return;
    if (existing.status === targetStatus && !beforeTaskId && !afterTaskId) {
      return;
    }

    const previous = localTasks;
    setLocalTasks((prev) =>
      prev.map((t) => (t._id === taskId ? { ...t, status: targetStatus } : t))
    );

    try {
      if (typeof api.reorderTask === "function") {
        await api.reorderTask(projectId, taskId, {
          status: targetStatus,
          beforeTaskId,
          afterTaskId,
        });
      } else {
        const fd = new FormData();
        fd.append("status", targetStatus);
        await api.updateTask(projectId, taskId, fd);
      }
      onRefresh();
    } catch (err) {
      setLocalTasks(previous);
      notify(err.message || "Failed to move issue", "error");
    }
  };

  const resetCreateForm = () => {
    setTitle("");
    setDescription("");
    setIssueType("task");
    setPriority("medium");
    setStatus(workflowColumns[0]?.id || "todo");
    setAssignedTo("");
    setEpicId("");
    setStoryPoints("");
    setDueDate("");
    setFiles([]);
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      if (description.trim()) formData.append("description", description.trim());
      formData.append("issueType", issueType);
      formData.append("priority", priority);
      formData.append("status", status);
      if (assignedTo) formData.append("assignedTo", assignedTo);
      if (epicId && issueType !== "epic") formData.append("epic", epicId);
      if (storyPoints !== "") formData.append("storyPoints", storyPoints);
      if (dueDate) formData.append("dueDate", dueDate);
      for (const f of files) {
        formData.append("attachments", f);
      }

      await api.createTask(projectId, formData);
      notify("Task created", "success");
      resetCreateForm();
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
            style={{ width: 145, height: 34, fontSize: 13 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            {workflowColumns.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: 130, height: 34, fontSize: 13 }}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by type"
          >
            <option value="all">All types</option>
            {ISSUE_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>

          {viewMode === "board" && (
            <select
              className="select"
              style={{ width: 155, height: 34, fontSize: 13 }}
              value={swimlane}
              onChange={(e) => setSwimlane(e.target.value)}
              aria-label="Swimlanes"
            >
              <option value="none">Swimlanes: None</option>
              <option value="assignee">Swimlanes: Assignee</option>
              <option value="epic">Swimlanes: Epic</option>
              <option value="priority">Swimlanes: Priority</option>
            </select>
          )}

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

        {allowIssueEdit && (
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
            {localTasks.length === 0
              ? "Create your first task to organize work and subtasks for this project."
              : "Try clearing your search or status filter."}
          </p>
          {allowIssueEdit && localTasks.length === 0 && (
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
        <BoardView
          columns={workflowColumns}
          tasks={filteredTasks}
          onSelectTask={setSelectedTaskId}
          onMoveTask={handleMoveTask}
          canEdit={allowIssueEdit}
          swimlane={swimlane}
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Issue</th>
                <th>Type</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Points</th>
                <th>Due</th>
                <th>Assignee</th>
                <th>Files</th>
              </tr>
            </thead>
            <tbody>
              {filteredTasks.map((task) => {
                const col = columnMap[task.status];
                const isOverdue =
                  task.dueDate &&
                  col?.category !== "done" &&
                  new Date(task.dueDate).getTime() < Date.now();
                return (
                  <tr
                    key={task._id}
                    className="clickable"
                    onClick={() => setSelectedTaskId(task._id)}
                  >
                    <td>
                      <span className="task-key">{getDisplayKey(task)}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{task.title}</div>
                      {task.description && (
                        <div
                          style={{
                            fontSize: 12.5,
                            color: "var(--ink-secondary)",
                            maxWidth: 380,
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
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 12.5,
                        }}
                      >
                        <IssueTypeIcon
                          type={task.issueType || "task"}
                          size={14}
                        />
                        {ISSUE_TYPE_LABELS[task.issueType || "task"] || "Task"}
                      </span>
                    </td>
                    <td>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 12.5,
                        }}
                      >
                        <PriorityIcon
                          priority={task.priority || "medium"}
                          size={14}
                        />
                        {ISSUE_PRIORITY_LABELS[task.priority || "medium"] ||
                          "Medium"}
                      </span>
                    </td>
                    <td>
                      <span className={`status-pill ${col?.category || task.status}`}>
                        <span
                          className={`status-dot ${col?.category || task.status}`}
                        />
                        {col?.name || STATUS_LABELS[task.status] || task.status}
                      </span>
                    </td>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
                      {task.storyPoints ?? "—"}
                    </td>
                    <td
                      style={{
                        fontSize: 12.5,
                        color: isOverdue
                          ? "var(--danger)"
                          : "var(--ink-secondary)",
                        fontWeight: isOverdue ? 600 : 400,
                      }}
                    >
                      {task.dueDate ? formatDate(task.dueDate) : "—"}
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
                              task.assignedTo.fullName ||
                                task.assignedTo.username
                            )}
                          </span>
                          <span>
                            {task.assignedTo.fullName ||
                              task.assignedTo.username}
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination?.hasNextPage && onLoadMore && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onLoadMore}
            disabled={loadingMore}
          >
            {loadingMore
              ? "Loading..."
              : `Load more tasks (${localTasks.length} of ${pagination.total})`}
          </button>
        </div>
      )}

      {showCreate && (
        <Modal
          title="New Issue"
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

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 12,
              }}
            >
              <div className="field">
                <label className="field-label" htmlFor="task-type">
                  Issue Type
                </label>
                <select
                  id="task-type"
                  className="select"
                  value={issueType}
                  onChange={(e) => setIssueType(e.target.value)}
                >
                  {ISSUE_TYPES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="task-priority">
                  Priority
                </label>
                <select
                  id="task-priority"
                  className="select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  {ISSUE_PRIORITIES.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="task-desc">
                Description
              </label>
              <textarea
                id="task-desc"
                className="textarea"
                placeholder="Context, acceptance criteria, or Markdown links..."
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
                  {workflowColumns.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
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

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr",
                gap: 12,
              }}
            >
              <div className="field">
                <label className="field-label" htmlFor="task-epic">
                  Epic
                </label>
                <select
                  id="task-epic"
                  className="select"
                  value={epicId}
                  onChange={(e) => setEpicId(e.target.value)}
                  disabled={issueType === "epic"}
                >
                  <option value="">None</option>
                  {epics.map((ep) => (
                    <option key={ep._id} value={ep._id}>
                      {ep.issueKey ? `${ep.issueKey} — ` : ""}
                      {ep.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="task-points">
                  Story Points
                </label>
                <input
                  id="task-points"
                  type="number"
                  min="0"
                  max="1000"
                  step="0.5"
                  className="input"
                  placeholder="e.g. 5"
                  value={storyPoints}
                  onChange={(e) => setStoryPoints(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="task-due-date">
                  Due Date
                </label>
                <input
                  id="task-due-date"
                  type="date"
                  className="input"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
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
          project={project}
          allTasks={localTasks}
          sprints={sprints}
          components={components}
          versions={versions}
          taskId={selectedTaskId}
          role={role}
          members={members}
          onClose={() => setSelectedTaskId(null)}
          onSelectTask={(nextId) => setSelectedTaskId(nextId)}
          onChanged={onRefresh}
        />
      )}
    </div>
  );
}
