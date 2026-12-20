import React, { useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  canCreateOrEditIssues,
  canManageSprints,
  DEFAULT_WORKFLOW_COLUMNS,
  STATUS_LABELS,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import { PlusIcon } from "./Icons.jsx";
import { Modal } from "./Modal.jsx";
import { IssueTypeIcon, PriorityIcon } from "./RichIcons.jsx";

function getDisplayKey(task) {
  if (task.issueKey) return task.issueKey;
  return `TASK-${[...String(task._id || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9000, 0) + 1000}`;
}

export function BacklogView({
  projectId,
  project,
  role,
  tasks = [],
  sprints = [],
  onRefresh,
  onSelectTask,
}) {
  const { api, notify } = useAuth();
  const [showEpicsPanel, setShowEpicsPanel] = useState(true);
  const [selectedEpicId, setSelectedEpicId] = useState("");
  const [collapsedIds, setCollapsedIds] = useState({});
  const [draggedTaskId, setDraggedTaskId] = useState(null);

  // Inline create issue state per bucket ("backlog" or sprintId)
  const [inlineDrafts, setInlineDrafts] = useState({});
  const [creatingSprint, setCreatingSprint] = useState(false);

  // Start sprint modal
  const [startModalSprint, setStartModalSprint] = useState(null);
  const [startName, setStartName] = useState("");
  const [startGoal, setStartGoal] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [submittingSprintAction, setSubmittingSprintAction] = useState(false);

  // Complete sprint modal
  const [completeModalSprint, setCompleteModalSprint] = useState(null);
  const [moveIncompleteTo, setMoveIncompleteTo] = useState("");

  const allowSprints = canManageSprints(role);
  const allowEdit = canCreateOrEditIssues(role);

  const workflowColumns = useMemo(() => {
    const cols = project?.workflowColumns;
    return Array.isArray(cols) && cols.length > 0
      ? cols
      : DEFAULT_WORKFLOW_COLUMNS;
  }, [project]);

  const categoryByStatus = useMemo(
    () => Object.fromEntries(workflowColumns.map((c) => [c.id, c.category])),
    [workflowColumns]
  );

  const epics = useMemo(
    () => tasks.filter((t) => t.issueType === "epic"),
    [tasks]
  );

  const epicStats = useMemo(() => {
    const map = {};
    for (const ep of epics) {
      map[ep._id] = { total: 0, done: 0, points: 0 };
    }
    for (const t of tasks) {
      if (t.issueType === "epic") continue;
      const eId = typeof t.epic === "object" ? t.epic?._id : t.epic;
      if (eId && map[eId]) {
        map[eId].total += 1;
        map[eId].points += Number(t.storyPoints) || 0;
        if (categoryByStatus[t.status] === "done") {
          map[eId].done += 1;
        }
      }
    }
    return map;
  }, [epics, tasks, categoryByStatus]);

  const visibleIssues = useMemo(() => {
    return tasks.filter((t) => {
      if (t.issueType === "epic") return false;
      if (!selectedEpicId) return true;
      const eId = typeof t.epic === "object" ? t.epic?._id : t.epic;
      return eId === selectedEpicId;
    });
  }, [tasks, selectedEpicId]);

  const activeSprint = useMemo(
    () => sprints.find((s) => s.status === "active") || null,
    [sprints]
  );

  const plannedSprints = useMemo(
    () => sprints.filter((s) => s.status === "planned"),
    [sprints]
  );

  const orderedSprints = useMemo(
    () => [...(activeSprint ? [activeSprint] : []), ...plannedSprints],
    [activeSprint, plannedSprints]
  );

  const issuesByBucket = useMemo(() => {
    const map = { backlog: [] };
    for (const s of orderedSprints) map[s._id] = [];
    for (const t of visibleIssues) {
      const sId = typeof t.sprint === "object" ? t.sprint?._id : t.sprint;
      if (sId && map[sId]) {
        map[sId].push(t);
      } else {
        map.backlog.push(t);
      }
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    }
    return map;
  }, [visibleIssues, orderedSprints]);

  const computePointsSummary = (bucketTasks) => {
    const totals = { todo: 0, in_progress: 0, done: 0 };
    for (const t of bucketTasks) {
      const cat = categoryByStatus[t.status] || "todo";
      totals[cat] = (totals[cat] || 0) + (Number(t.storyPoints) || 0);
    }
    return totals;
  };

  const handleMoveToSprint = async (taskId, targetSprintId) => {
    try {
      const fd = new FormData();
      fd.append("sprint", targetSprintId || "");
      await api.updateTask(projectId, taskId, fd);
      onRefresh();
    } catch (err) {
      notify(err.message || "Failed to move issue", "error");
    }
  };

  const handleLinkToEpic = async (taskId, epicId) => {
    try {
      const fd = new FormData();
      fd.append("epic", epicId);
      await api.updateTask(projectId, taskId, fd);
      notify("Linked issue to Epic", "success");
      onRefresh();
    } catch (err) {
      notify(err.message || "Failed to link Epic", "error");
    }
  };

  const handleInlineCreate = async (e, sprintId) => {
    e.preventDefault();
    const bucketKey = sprintId || "backlog";
    const draftTitle = (inlineDrafts[bucketKey] || "").trim();
    if (!draftTitle) return;
    try {
      const fd = new FormData();
      fd.append("title", draftTitle);
      fd.append("issueType", "story");
      fd.append("status", workflowColumns[0]?.id || "todo");
      if (sprintId) fd.append("sprint", sprintId);
      if (selectedEpicId) fd.append("epic", selectedEpicId);
      await api.createTask(projectId, fd);
      setInlineDrafts((prev) => ({ ...prev, [bucketKey]: "" }));
      notify("Issue created", "success");
      onRefresh();
    } catch (err) {
      notify(err.message || "Failed to create issue", "error");
    }
  };

  const handleCreateSprint = async () => {
    setCreatingSprint(true);
    try {
      const nextNum = sprints.length + 1;
      await api.createSprint(projectId, { name: `Sprint ${nextNum}` });
      notify("Sprint created", "success");
      onRefresh();
    } catch (err) {
      notify(err.message || "Failed to create sprint", "error");
    } finally {
      setCreatingSprint(false);
    }
  };

  const handleDeleteSprint = async (sprint) => {
    if (!window.confirm(`Delete ${sprint.name}? Issues will move to Backlog.`)) {
      return;
    }
    try {
      await api.deleteSprint(projectId, sprint._id);
      notify("Sprint deleted");
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const openStartModal = (sprint) => {
    setStartModalSprint(sprint);
    setStartName(sprint.name || "");
    setStartGoal(sprint.goal || "");
    const today = new Date();
    const twoWeeks = new Date(today.getTime() + 14 * 86400000);
    setStartDate(
      sprint.startDate
        ? new Date(sprint.startDate).toISOString().slice(0, 10)
        : today.toISOString().slice(0, 10)
    );
    setEndDate(
      sprint.endDate
        ? new Date(sprint.endDate).toISOString().slice(0, 10)
        : twoWeeks.toISOString().slice(0, 10)
    );
  };

  const handleStartSprint = async (e) => {
    e.preventDefault();
    if (!startModalSprint) return;
    setSubmittingSprintAction(true);
    try {
      await api.startSprint(projectId, startModalSprint._id, {
        name: startName.trim(),
        goal: startGoal.trim(),
        startDate,
        endDate,
      });
      notify("Sprint started", "success");
      setStartModalSprint(null);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSubmittingSprintAction(false);
    }
  };

  const handleCompleteSprint = async (e) => {
    e.preventDefault();
    if (!completeModalSprint) return;
    setSubmittingSprintAction(true);
    try {
      await api.completeSprint(projectId, completeModalSprint._id, {
        moveIncompleteToSprintId: moveIncompleteTo || null,
      });
      notify("Sprint completed", "success");
      setCompleteModalSprint(null);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSubmittingSprintAction(false);
    }
  };

  const completeStats = useMemo(() => {
    if (!completeModalSprint) return { done: 0, incomplete: 0 };
    const sprintIssues = issuesByBucket[completeModalSprint._id] || [];
    let done = 0;
    let incomplete = 0;
    for (const t of sprintIssues) {
      if (categoryByStatus[t.status] === "done") done += 1;
      else incomplete += 1;
    }
    return { done, incomplete };
  }, [completeModalSprint, issuesByBucket, categoryByStatus]);

  const handleDropOnBucket = (e, targetSprintId) => {
    e.preventDefault();
    if (!allowEdit) return;
    let taskId = draggedTaskId;
    try {
      const dt = e.dataTransfer?.getData("text/plain");
      if (dt) taskId = dt;
    } catch {
      // ignore
    }
    setDraggedTaskId(null);
    if (taskId) handleMoveToSprint(taskId, targetSprintId);
  };

  const renderIssueRow = (task) => {
    const key = getDisplayKey(task);
    const epicObj = typeof task.epic === "object" ? task.epic : null;
    const currentSprintId =
      typeof task.sprint === "object" ? task.sprint?._id || "" : task.sprint || "";

    return (
      <div
        key={task._id}
        className="backlog-issue-row"
        draggable={allowEdit}
        onDragStart={(e) => {
          setDraggedTaskId(task._id);
          try {
            e.dataTransfer?.setData("text/plain", task._id);
          } catch {
            // ignore
          }
        }}
        onClick={() => onSelectTask?.(task._id)}
      >
        <div className="backlog-issue-left">
          <IssueTypeIcon type={task.issueType || "task"} size={15} />
          <span className="task-key">{key}</span>
          <span className="backlog-issue-title">{task.title}</span>
          {epicObj && (
            <span className="epic-pill">
              {epicObj.issueKey || epicObj.title}
            </span>
          )}
        </div>

        <div
          className="backlog-issue-right"
          onClick={(e) => e.stopPropagation()}
        >
          <span className={`status-pill ${categoryByStatus[task.status] || task.status}`}>
            {STATUS_LABELS[task.status] || task.status}
          </span>
          <PriorityIcon priority={task.priority || "medium"} size={14} />
          {task.storyPoints !== null &&
            task.storyPoints !== undefined &&
            task.storyPoints !== "" && (
              <span className="story-points-badge">{task.storyPoints}</span>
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
          {allowEdit && (
            <select
              aria-label={`Move ${key} to sprint`}
              className="board-move-select"
              value={currentSprintId}
              onChange={(e) => handleMoveToSprint(task._id, e.target.value)}
            >
              <option value="">Backlog</option>
              {orderedSprints.map((sp) => (
                <option key={sp._id} value={sp._id}>
                  {sp.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    );
  };

  const renderBucket = ({ id, title, sprint = null, bucketTasks }) => {
    const isCollapsed = !!collapsedIds[id];
    const pts = computePointsSummary(bucketTasks);
    const draftKey = sprint?._id || "backlog";

    return (
      <section
        key={id}
        data-sprint-bucket={draftKey}
        className="backlog-bucket"
        onDragOver={(e) => {
          if (allowEdit) e.preventDefault();
        }}
        onDrop={(e) => handleDropOnBucket(e, sprint?._id || "")}
      >
        <div className="backlog-bucket-header">
          <button
            type="button"
            className="backlog-collapse-btn"
            onClick={() =>
              setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }))
            }
          >
            <span>{isCollapsed ? "▸" : "▾"}</span>
            <strong>{title}</strong>
            <span className="project-nav-count">{bucketTasks.length}</span>
          </button>

          {sprint && (
            <span
              className={`sprint-status-badge ${sprint.status}`}
            >
              {sprint.status === "active" ? "Active" : "Planned"}
            </span>
          )}

          {sprint?.startDate && sprint?.endDate && (
            <span className="sprint-dates">
              {formatDate(sprint.startDate)} – {formatDate(sprint.endDate)}
            </span>
          )}

          <div className="backlog-bucket-actions">
            <div className="sprint-points-pills" title="Story points by status">
              <span className="pts-pill todo">{pts.todo}</span>
              <span className="pts-pill in_progress">{pts.in_progress}</span>
              <span className="pts-pill done">{pts.done}</span>
            </div>

            {allowSprints && sprint?.status === "planned" && (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!!activeSprint}
                  title={
                    activeSprint
                      ? "Complete the active sprint before starting another"
                      : "Start sprint"
                  }
                  onClick={() => openStartModal(sprint)}
                >
                  Start sprint
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleDeleteSprint(sprint)}
                >
                  Delete
                </button>
              </>
            )}

            {allowSprints && sprint?.status === "active" && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setCompleteModalSprint(sprint);
                  setMoveIncompleteTo(plannedSprints[0]?._id || "");
                }}
              >
                Complete sprint
              </button>
            )}
          </div>
        </div>

        {!isCollapsed && (
          <div className="backlog-bucket-body">
            {bucketTasks.length === 0 ? (
              <div className="backlog-empty-drop">
                Drag issues here or create one below.
              </div>
            ) : (
              <div className="backlog-issues-list">
                {bucketTasks.map(renderIssueRow)}
              </div>
            )}

            {allowEdit && (
              <form
                onSubmit={(e) => handleInlineCreate(e, sprint?._id || "")}
                className="backlog-inline-create"
              >
                <input
                  className="input"
                  placeholder={`+ Create issue in ${title}...`}
                  value={inlineDrafts[draftKey] || ""}
                  onChange={(e) =>
                    setInlineDrafts((prev) => ({
                      ...prev,
                      [draftKey]: e.target.value,
                    }))
                  }
                />
                <button
                  type="submit"
                  className="btn btn-secondary btn-sm"
                  disabled={!(inlineDrafts[draftKey] || "").trim()}
                >
                  Create
                </button>
              </form>
            )}
          </div>
        )}
      </section>
    );
  };

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <button
            type="button"
            className={`btn btn-secondary btn-sm ${showEpicsPanel ? "active" : ""}`}
            onClick={() => setShowEpicsPanel((p) => !p)}
          >
            {showEpicsPanel ? "Hide Epics" : "Show Epics"} ({epics.length})
          </button>
          {selectedEpicId && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedEpicId("")}
            >
              Clear Epic filter
            </button>
          )}
        </div>

        {allowSprints && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleCreateSprint}
            disabled={creatingSprint}
          >
            <PlusIcon /> {creatingSprint ? "Creating..." : "Create sprint"}
          </button>
        )}
      </div>

      <div className={`backlog-layout ${showEpicsPanel ? "with-epics" : ""}`}>
        {showEpicsPanel && (
          <aside className="epics-panel" aria-label="Epics panel">
            <div className="epics-panel-header">
              <strong>Epics</strong>
              {selectedEpicId && (
                <button
                  type="button"
                  className="btn-link-sm"
                  onClick={() => setSelectedEpicId("")}
                >
                  All
                </button>
              )}
            </div>
            {epics.length === 0 ? (
              <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                No Epics yet. Create an Epic from the Board or List view.
              </div>
            ) : (
              <div className="epics-list">
                {epics.map((ep) => {
                  const st = epicStats[ep._id] || { total: 0, done: 0, points: 0 };
                  const pct = st.total > 0 ? Math.round((st.done / st.total) * 100) : 0;
                  const isSelected = selectedEpicId === ep._id;
                  return (
                    <div
                      key={ep._id}
                      className={`epic-panel-card ${isSelected ? "selected" : ""}`}
                      onClick={() =>
                        setSelectedEpicId((prev) =>
                          prev === ep._id ? "" : ep._id
                        )
                      }
                      onDragOver={(e) => {
                        if (allowEdit) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (!allowEdit) return;
                        let taskId = draggedTaskId;
                        try {
                          const dt = e.dataTransfer?.getData("text/plain");
                          if (dt) taskId = dt;
                        } catch {
                          // ignore
                        }
                        if (taskId) handleLinkToEpic(taskId, ep._id);
                      }}
                    >
                      <div className="epic-panel-title">
                        <span className="epic-pill">{ep.issueKey || "EPIC"}</span>
                        <span>{ep.title}</span>
                      </div>
                      <div className="epic-panel-meta">
                        <span>
                          {st.done}/{st.total} done
                        </span>
                        <span>{st.points} pts</span>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}

        <div className="backlog-sprints-col">
          {orderedSprints.map((sp) =>
            renderBucket({
              id: sp._id,
              title: sp.name,
              sprint: sp,
              bucketTasks: issuesByBucket[sp._id] || [],
            })
          )}
          {renderBucket({
            id: "backlog",
            title: "Backlog",
            sprint: null,
            bucketTasks: issuesByBucket.backlog || [],
          })}
        </div>
      </div>

      {startModalSprint && (
        <Modal
          title={`Start ${startModalSprint.name}`}
          onClose={() => setStartModalSprint(null)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStartModalSprint(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="start-sprint-form"
                className="btn btn-primary"
                disabled={submittingSprintAction}
              >
                {submittingSprintAction ? "Starting..." : "Start sprint"}
              </button>
            </>
          }
        >
          <form
            id="start-sprint-form"
            onSubmit={handleStartSprint}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="field">
              <label className="field-label" htmlFor="sprint-start-name">
                Sprint name
              </label>
              <input
                id="sprint-start-name"
                className="input"
                value={startName}
                onChange={(e) => setStartName(e.target.value)}
                required
              />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="field">
                <label className="field-label" htmlFor="sprint-start-date">
                  Start date
                </label>
                <input
                  id="sprint-start-date"
                  type="date"
                  className="input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="sprint-end-date">
                  End date
                </label>
                <input
                  id="sprint-end-date"
                  type="date"
                  className="input"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="sprint-goal">
                Sprint goal
              </label>
              <textarea
                id="sprint-goal"
                className="textarea"
                rows={2}
                value={startGoal}
                onChange={(e) => setStartGoal(e.target.value)}
                placeholder="What is the goal for this sprint?"
              />
            </div>
          </form>
        </Modal>
      )}

      {completeModalSprint && (
        <Modal
          title={`Complete ${completeModalSprint.name}`}
          onClose={() => setCompleteModalSprint(null)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setCompleteModalSprint(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="complete-sprint-form"
                className="btn btn-primary"
                disabled={submittingSprintAction}
              >
                {submittingSprintAction ? "Completing..." : "Complete sprint"}
              </button>
            </>
          }
        >
          <form
            id="complete-sprint-form"
            onSubmit={handleCompleteSprint}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <p style={{ margin: 0, fontSize: 13.5, color: "var(--ink-secondary)" }}>
              <strong>{completeStats.done}</strong> completed issue(s) and{" "}
              <strong>{completeStats.incomplete}</strong> incomplete issue(s).
            </p>
            {completeStats.incomplete > 0 && (
              <div className="field">
                <label className="field-label" htmlFor="move-incomplete-to">
                  Move incomplete issues to
                </label>
                <select
                  id="move-incomplete-to"
                  className="select"
                  value={moveIncompleteTo}
                  onChange={(e) => setMoveIncompleteTo(e.target.value)}
                >
                  <option value="">Backlog</option>
                  {plannedSprints.map((sp) => (
                    <option key={sp._id} value={sp._id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </form>
        </Modal>
      )}
    </div>
  );
}
