import React, { useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  canCreateOrEditIssues,
  DEFAULT_WORKFLOW_COLUMNS,
} from "../utils/constants.js";
import { IssueTypeIcon } from "./RichIcons.jsx";

function toDayMs(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function toInputDate(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

const DAY_MS = 86400000;

export function TimelineView({
  projectId,
  project,
  role,
  tasks = [],
  sprints = [],
  onSelectTask,
  onRefresh,
}) {
  const { api, notify } = useAuth();
  const [zoom, setZoom] = useState("month");
  const [expandedEpics, setExpandedEpics] = useState({});
  const allowEdit = canCreateOrEditIssues(role);

  const categoryByStatus = useMemo(() => {
    const cols =
      Array.isArray(project?.workflowColumns) &&
      project.workflowColumns.length > 0
        ? project.workflowColumns
        : DEFAULT_WORKFLOW_COLUMNS;
    return Object.fromEntries(cols.map((c) => [c.id, c.category]));
  }, [project]);

  const epics = useMemo(
    () => tasks.filter((t) => t.issueType === "epic"),
    [tasks]
  );

  const childrenByEpic = useMemo(() => {
    const map = {};
    for (const t of tasks) {
      if (t.issueType === "epic") continue;
      const eId = typeof t.epic === "object" ? t.epic?._id : t.epic;
      if (eId) {
        if (!map[eId]) map[eId] = [];
        map[eId].push(t);
      }
    }
    return map;
  }, [tasks]);

  // Compute timeline window
  const { windowStartMs, windowEndMs, ticks } = useMemo(() => {
    const spanDays = zoom === "week" ? 21 : zoom === "quarter" ? 90 : 42;
    const allDates = [];
    for (const t of tasks) {
      const s = toDayMs(t.startDate);
      const d = toDayMs(t.dueDate);
      if (s) allDates.push(s);
      if (d) allDates.push(d);
    }
    for (const sp of sprints) {
      const s = toDayMs(sp.startDate);
      const e = toDayMs(sp.endDate);
      if (s) allDates.push(s);
      if (e) allDates.push(e);
    }
    const now = new Date();
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const minMs = allDates.length > 0 ? Math.min(...allDates) : todayMs - 7 * DAY_MS;
    const startMs = minMs - 2 * DAY_MS;
    const endMs = startMs + spanDays * DAY_MS;

    const stepDays = zoom === "week" ? 3 : zoom === "quarter" ? 14 : 7;
    const tickList = [];
    for (let cur = startMs; cur <= endMs; cur += stepDays * DAY_MS) {
      const dt = new Date(cur);
      tickList.push({
        ms: cur,
        label: dt.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        pct: ((cur - startMs) / (endMs - startMs)) * 100,
      });
    }
    return { windowStartMs: startMs, windowEndMs: endMs, ticks: tickList };
  }, [tasks, sprints, zoom]);

  const computeBarStyle = (startVal, dueVal) => {
    const sMs = toDayMs(startVal);
    const dMs = toDayMs(dueVal);
    if (!sMs && !dMs) return null;
    const effectiveStart = sMs || dMs - 3 * DAY_MS;
    const effectiveEnd = Math.max(effectiveStart + DAY_MS, dMs || effectiveStart + 5 * DAY_MS);
    const total = windowEndMs - windowStartMs;
    const left = Math.max(0, Math.min(96, ((effectiveStart - windowStartMs) / total) * 100));
    const right = Math.max(left + 3, Math.min(100, ((effectiveEnd - windowStartMs) / total) * 100));
    return { left: `${left}%`, width: `${Math.max(3, right - left)}%` };
  };

  const handleDateChange = async (taskId, field, value) => {
    if (!allowEdit) return;
    try {
      const fd = new FormData();
      fd.append(field, value);
      await api.updateTask(projectId, taskId, fd);
      notify("Timeline date updated", "success");
      onRefresh?.();
    } catch (err) {
      notify(err.message || "Failed to update date", "error");
    }
  };

  const renderRow = (issue, isChild = false, progressPct = null) => {
    const bar = computeBarStyle(issue.startDate, issue.dueDate);
    return (
      <div
        key={issue._id}
        className={`timeline-row ${isChild ? "child-row" : "epic-row"}`}
      >
        <div className="timeline-label-cell">
          {!isChild && (
            <button
              type="button"
              className="btn-icon"
              aria-label={`Toggle ${issue.title}`}
              onClick={() =>
                setExpandedEpics((prev) => ({
                  ...prev,
                  [issue._id]: !prev[issue._id],
                }))
              }
            >
              {expandedEpics[issue._id] ? "▾" : "▸"}
            </button>
          )}
          <IssueTypeIcon type={issue.issueType || "task"} size={14} />
          <button
            type="button"
            className="crumb-link timeline-title-btn"
            onClick={() => onSelectTask?.(issue._id)}
          >
            <span className="task-key">{issue.issueKey || ""}</span>{" "}
            {issue.title}
          </button>
          {progressPct !== null && (
            <span className="timeline-progress-badge">{progressPct}%</span>
          )}
        </div>

        <div className="timeline-dates-cell">
          <input
            type="date"
            aria-label={`${issue.title} start date`}
            className="timeline-date-input"
            value={toInputDate(issue.startDate)}
            disabled={!allowEdit}
            onChange={(e) =>
              handleDateChange(issue._id, "startDate", e.target.value)
            }
          />
          <input
            type="date"
            aria-label={`${issue.title} due date`}
            className="timeline-date-input"
            value={toInputDate(issue.dueDate)}
            disabled={!allowEdit}
            onChange={(e) =>
              handleDateChange(issue._id, "dueDate", e.target.value)
            }
          />
        </div>

        <div className="timeline-track-cell">
          {bar ? (
            <div
              className={`timeline-bar ${isChild ? "child" : "epic"}`}
              style={bar}
              title={`${issue.title}: ${toInputDate(issue.startDate) || "?"} → ${toInputDate(issue.dueDate) || "?"}`}
              onClick={() => onSelectTask?.(issue._id)}
            >
              {progressPct !== null && (
                <div
                  className="timeline-bar-progress"
                  style={{ width: `${progressPct}%` }}
                />
              )}
              <span className="timeline-bar-text">{issue.issueKey || issue.title}</span>
            </div>
          ) : (
            <span className="timeline-unscheduled">Unscheduled</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <span style={{ fontSize: 13.5, color: "var(--ink-secondary)" }}>
            Roadmap ({epics.length} Epic{epics.length === 1 ? "" : "s"})
          </span>
        </div>
        <div className="segmented" role="group" aria-label="Timeline zoom">
          {["week", "month", "quarter"].map((z) => (
            <button
              key={z}
              type="button"
              className={`segmented-btn ${zoom === z ? "active" : ""}`}
              onClick={() => setZoom(z)}
            >
              {z[0].toUpperCase() + z.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {epics.length === 0 ? (
        <div className="empty-state">
          <h3>No Epics to display on Roadmap</h3>
          <p>
            Create an Epic with start and due dates to visualize your project
            timeline.
          </p>
        </div>
      ) : (
        <div className="timeline-grid">
          {/* Header with Sprint bands & date ticks */}
          <div className="timeline-header-row">
            <div className="timeline-label-cell">
              <strong>Epic / Issue</strong>
            </div>
            <div className="timeline-dates-cell">
              <strong>Start / Due</strong>
            </div>
            <div className="timeline-track-cell timeline-axis">
              {sprints.map((sp) => {
                const band = computeBarStyle(sp.startDate, sp.endDate);
                if (!band) return null;
                return (
                  <div
                    key={sp._id}
                    className={`timeline-sprint-band ${sp.status}`}
                    style={band}
                    title={sp.name}
                  >
                    {sp.name}
                  </div>
                );
              })}
              {ticks.map((tk) => (
                <span
                  key={tk.ms}
                  className="timeline-tick"
                  style={{ left: `${tk.pct}%` }}
                >
                  {tk.label}
                </span>
              ))}
            </div>
          </div>

          {epics.map((ep) => {
            const children = childrenByEpic[ep._id] || [];
            const doneCount = children.filter(
              (c) => categoryByStatus[c.status] === "done"
            ).length;
            const pct =
              children.length > 0
                ? Math.round((doneCount / children.length) * 100)
                : categoryByStatus[ep.status] === "done"
                  ? 100
                  : 0;

            return (
              <React.Fragment key={ep._id}>
                {renderRow(ep, false, pct)}
                {expandedEpics[ep._id] &&
                  children.map((child) => renderRow(child, true, null))}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
