import React, { useMemo, useState } from "react";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import { PaperclipIcon } from "./Icons.jsx";
import { IssueTypeIcon, PriorityIcon } from "./RichIcons.jsx";

function getDisplayKey(task) {
  if (task.issueKey) return task.issueKey;
  return `TASK-${[...String(task._id || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9000, 0) + 1000}`;
}

function isOverdue(task, columnCategory) {
  if (!task?.dueDate || columnCategory === "done") return false;
  const due = new Date(task.dueDate);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() < Date.now();
}

function getSubtaskStats(task) {
  if (typeof task.subtaskCount === "number") {
    return {
      total: task.subtaskCount,
      done: task.completedSubtaskCount || 0,
    };
  }
  const subs = task.subtasks || [];
  return {
    total: subs.length,
    done: subs.filter((s) => s.isCompleted).length,
  };
}

function buildSwimlanes(tasks, swimlane) {
  if (swimlane === "assignee") {
    const groups = new Map();
    for (const t of tasks) {
      const id = t.assignedTo?._id || "__unassigned__";
      const label =
        t.assignedTo?.fullName || t.assignedTo?.username || "Unassigned";
      if (!groups.has(id)) groups.set(id, { id, label, tasks: [] });
      groups.get(id).tasks.push(t);
    }
    return Array.from(groups.values());
  }

  if (swimlane === "epic") {
    const groups = new Map();
    for (const t of tasks) {
      const epicObj = typeof t.epic === "object" ? t.epic : null;
      const id = epicObj?._id || (typeof t.epic === "string" ? t.epic : "__no_epic__");
      const label = epicObj
        ? `${epicObj.issueKey ? `${epicObj.issueKey} ` : ""}${epicObj.title}`
        : "No Epic";
      if (!groups.has(id)) groups.set(id, { id, label, tasks: [] });
      groups.get(id).tasks.push(t);
    }
    return Array.from(groups.values());
  }

  if (swimlane === "priority") {
    const order = ISSUE_PRIORITIES.map((p) => p.key);
    const groups = new Map();
    for (const key of order) {
      groups.set(key, {
        id: key,
        label: ISSUE_PRIORITY_LABELS[key] || key,
        tasks: [],
      });
    }
    for (const t of tasks) {
      const p = t.priority || "medium";
      if (!groups.has(p)) {
        groups.set(p, { id: p, label: p, tasks: [] });
      }
      groups.get(p).tasks.push(t);
    }
    return Array.from(groups.values()).filter((g) => g.tasks.length > 0);
  }

  return [{ id: "all", label: null, tasks }];
}

export function BoardView({
  columns,
  tasks,
  onSelectTask,
  onMoveTask,
  canEdit = false,
  swimlane = "none",
}) {
  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [dragOverColId, setDragOverColId] = useState(null);

  const activeColumns = useMemo(() => {
    const cols =
      Array.isArray(columns) && columns.length > 0
        ? columns
        : DEFAULT_WORKFLOW_COLUMNS;
    return [...cols].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [columns]);

  const columnCounts = useMemo(() => {
    const counts = {};
    for (const col of activeColumns) counts[col.id] = 0;
    for (const t of tasks) {
      counts[t.status] = (counts[t.status] || 0) + 1;
    }
    return counts;
  }, [activeColumns, tasks]);

  const lanes = useMemo(
    () => buildSwimlanes(tasks, swimlane),
    [tasks, swimlane]
  );

  const handleDragStart = (e, taskId) => {
    if (!canEdit) return;
    setDraggedTaskId(taskId);
    try {
      e.dataTransfer?.setData("text/plain", taskId);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    } catch {
      // jsdom DataTransfer fallback
    }
  };

  const handleDropOnColumn = (e, colId, colTasks) => {
    e.preventDefault();
    setDragOverColId(null);
    if (!canEdit || !onMoveTask) return;
    let taskId = draggedTaskId;
    try {
      const dtId = e.dataTransfer?.getData("text/plain");
      if (dtId) taskId = dtId;
    } catch {
      // ignore
    }
    setDraggedTaskId(null);
    if (!taskId) return;

    const lastTask = colTasks[colTasks.length - 1];
    const beforeTaskId = lastTask && lastTask._id !== taskId ? lastTask._id : null;
    onMoveTask(taskId, colId, beforeTaskId, null);
  };

  const renderCard = (task, col) => {
    const key = getDisplayKey(task);
    const epicObj = typeof task.epic === "object" ? task.epic : null;
    const labels = Array.isArray(task.labels) ? task.labels : [];
    const subStats = getSubtaskStats(task);
    const commentCount = task.commentCount ?? 0;
    const overdue = isOverdue(task, col.category);
    const hasPoints =
      task.storyPoints !== null &&
      task.storyPoints !== undefined &&
      task.storyPoints !== "";

    return (
      <article
        key={task._id}
        className={`task-card ${draggedTaskId === task._id ? "dragging" : ""}`}
        draggable={canEdit}
        onDragStart={(e) => handleDragStart(e, task._id)}
        onDragEnd={() => {
          setDraggedTaskId(null);
          setDragOverColId(null);
        }}
        onClick={() => onSelectTask(task._id)}
      >
        <div className="task-card-top">
          <div className="task-card-key-row">
            <IssueTypeIcon type={task.issueType || "task"} size={15} />
            <span className="task-key">{key}</span>
          </div>
          <div className="task-card-top-right">
            <PriorityIcon priority={task.priority || "medium"} size={14} />
            {hasPoints && (
              <span className="story-points-badge" title="Story points">
                {task.storyPoints}
              </span>
            )}
          </div>
        </div>

        <h4 className="task-card-title">{task.title}</h4>
        {task.description && (
          <p className="task-card-desc">{task.description}</p>
        )}

        {(epicObj || labels.length > 0) && (
          <div className="task-card-badges">
            {epicObj && (
              <span className="epic-pill" title={epicObj.title}>
                {epicObj.issueKey || epicObj.title}
              </span>
            )}
            {labels.slice(0, 3).map((lbl) => (
              <span key={lbl} className="label-chip">
                {lbl}
              </span>
            ))}
            {labels.length > 3 && (
              <span className="label-chip">+{labels.length - 3}</span>
            )}
          </div>
        )}

        <div className="task-card-footer">
          <div className="task-meta-pills">
            {subStats.total > 0 && (
              <span className="task-meta-pill" title="Subtasks completed">
                ✓ {subStats.done}/{subStats.total}
              </span>
            )}
            {commentCount > 0 && (
              <span className="task-meta-pill" title="Comments">
                💬 {commentCount}
              </span>
            )}
            {(task.attachments?.length || 0) > 0 && (
              <span className="task-meta-pill" title="Attachments">
                <PaperclipIcon /> {task.attachments.length}
              </span>
            )}
            {task.dueDate && (
              <span
                className={`task-meta-pill ${overdue ? "overdue-pill" : ""}`}
                title="Due date"
              >
                {formatDate(task.dueDate)}
              </span>
            )}
          </div>

          <div
            style={{ display: "flex", alignItems: "center", gap: 6 }}
            onClick={(e) => e.stopPropagation()}
          >
            {canEdit && onMoveTask && (
              <select
                aria-label={`Move ${key} status`}
                className="board-move-select"
                value={task.status}
                onChange={(e) =>
                  onMoveTask(task._id, e.target.value, null, null)
                }
              >
                {activeColumns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {task.assignedTo && (
              <span
                className="avatar avatar-sm"
                title={task.assignedTo.fullName || task.assignedTo.username}
              >
                {getInitials(
                  task.assignedTo.fullName || task.assignedTo.username
                )}
              </span>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="board-wrapper">
      {lanes.map((lane) => (
        <div key={lane.id} className="board-swimlane">
          {lane.label && (
            <div className="swimlane-header">
              <span>{lane.label}</span>
              <span className="project-nav-count">{lane.tasks.length}</span>
            </div>
          )}
          <div
            className="kanban-grid"
            style={{
              gridTemplateColumns: `repeat(${Math.max(activeColumns.length, 1)}, minmax(240px, 1fr))`,
            }}
          >
            {activeColumns.map((col) => {
              const colTasks = lane.tasks
                .filter((t) => t.status === col.id)
                .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
              const totalInCol = columnCounts[col.id] ?? colTasks.length;
              const wipExceeded =
                typeof col.wipLimit === "number" &&
                col.wipLimit > 0 &&
                totalInCol > col.wipLimit;

              return (
                <section
                  key={col.id}
                  data-column-id={col.id}
                  className={`kanban-col ${dragOverColId === col.id ? "drag-over" : ""} ${wipExceeded ? "wip-exceeded" : ""}`}
                  onDragOver={(e) => {
                    if (!canEdit) return;
                    e.preventDefault();
                    if (dragOverColId !== col.id) setDragOverColId(col.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverColId === col.id) setDragOverColId(null);
                  }}
                  onDrop={(e) => handleDropOnColumn(e, col.id, colTasks)}
                >
                  <div className="kanban-col-header">
                    <div className="kanban-col-title">
                      <span
                        className={`status-dot ${col.category || col.id}`}
                      />
                      <span>{col.name}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {typeof col.wipLimit === "number" && col.wipLimit > 0 ? (
                        <span
                          className={`wip-badge ${wipExceeded ? "exceeded" : ""}`}
                          title={
                            wipExceeded
                              ? `WIP limit exceeded (${totalInCol}/${col.wipLimit})`
                              : `WIP limit: ${col.wipLimit}`
                          }
                        >
                          {totalInCol}/{col.wipLimit}
                        </span>
                      ) : (
                        <span className="project-nav-count">{totalInCol}</span>
                      )}
                    </div>
                  </div>

                  <div className="kanban-cards">
                    {colTasks.map((task) => renderCard(task, col))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
