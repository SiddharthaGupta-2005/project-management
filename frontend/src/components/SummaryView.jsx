import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  ISSUE_PRIORITIES,
  STATUS_CATEGORIES,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";

export function SummaryView({ projectId, project, tasks = [] }) {
  const { api } = useAuth();
  const [summary, setSummary] = useState(null);
  const [activity, setActivity] = useState([]);

  const loadSummary = useCallback(async () => {
    if (!projectId) return;
    try {
      const [sumRes, actRes] = await Promise.all([
        typeof api.getProjectSummary === "function"
          ? api.getProjectSummary(projectId).catch(() => null)
          : Promise.resolve(null),
        typeof api.getProjectActivity === "function"
          ? api.getProjectActivity(projectId, { page: 1, limit: 15 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (sumRes?.data) setSummary(sumRes.data);
      if (Array.isArray(actRes?.data)) setActivity(actRes.data);
    } catch {
      // fallback to local task stats
    }
  }, [api, projectId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const categoryByStatus = useMemo(() => {
    const cols =
      Array.isArray(project?.workflowColumns) &&
      project.workflowColumns.length > 0
        ? project.workflowColumns
        : DEFAULT_WORKFLOW_COLUMNS;
    return Object.fromEntries(cols.map((c) => [c.id, c.category]));
  }, [project]);

  const computed = useMemo(() => {
    const byCategory = { todo: 0, in_progress: 0, done: 0 };
    const byPriority = Object.fromEntries(ISSUE_PRIORITIES.map((p) => [p.key, 0]));
    const workloadMap = new Map();
    let overdueCount = 0;

    for (const t of tasks) {
      const cat = categoryByStatus[t.status] || "todo";
      byCategory[cat] = (byCategory[cat] || 0) + 1;
      const p = t.priority || "medium";
      byPriority[p] = (byPriority[p] || 0) + 1;
      if (t.dueDate && cat !== "done" && new Date(t.dueDate).getTime() < Date.now()) {
        overdueCount += 1;
      }
      const key = t.assignedTo?._id || "__unassigned__";
      const label =
        t.assignedTo?.fullName || t.assignedTo?.username || "Unassigned";
      if (!workloadMap.has(key)) workloadMap.set(key, { key, label, count: 0 });
      workloadMap.get(key).count += 1;
    }

    return {
      total: summary?.totalIssues ?? tasks.length,
      byCategory: summary?.byCategory || byCategory,
      byPriority: summary?.byPriority || byPriority,
      overdueCount: summary?.overdueCount ?? overdueCount,
      workload: Array.from(workloadMap.values()).sort((a, b) => b.count - a.count),
    };
  }, [summary, tasks, categoryByStatus]);

  // SVG Donut math
  const totalCat =
    (computed.byCategory.todo || 0) +
    (computed.byCategory.in_progress || 0) +
    (computed.byCategory.done || 0);
  const radius = 44;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const donutSegments = STATUS_CATEGORIES.map((cat) => {
    const count = computed.byCategory[cat.key] || 0;
    const fraction = totalCat > 0 ? count / totalCat : 0;
    const length = fraction * circumference;
    const seg = {
      ...cat,
      count,
      dasharray: `${length} ${circumference - length}`,
      dashoffset: -cumulativeOffset,
    };
    cumulativeOffset += length;
    return seg;
  });

  const maxPriorityCount = Math.max(
    1,
    ...ISSUE_PRIORITIES.map((p) => computed.byPriority[p.key] || 0)
  );

  return (
    <div className="summary-grid">
      {/* KPI strip */}
      <div className="summary-kpis">
        <div className="surface-card summary-kpi-card">
          <div className="kpi-value">{computed.total}</div>
          <div className="kpi-label">Total Issues</div>
        </div>
        <div className="surface-card summary-kpi-card">
          <div className="kpi-value" style={{ color: "#16a34a" }}>
            {computed.byCategory.done || 0}
          </div>
          <div className="kpi-label">Completed</div>
        </div>
        <div className="surface-card summary-kpi-card">
          <div className="kpi-value" style={{ color: "#2563eb" }}>
            {computed.byCategory.in_progress || 0}
          </div>
          <div className="kpi-label">In Progress</div>
        </div>
        <div className="surface-card summary-kpi-card">
          <div
            className="kpi-value"
            style={{ color: computed.overdueCount > 0 ? "var(--danger)" : undefined }}
          >
            {computed.overdueCount}
          </div>
          <div className="kpi-label">Overdue</div>
        </div>
      </div>

      {/* Status Donut + Priority Breakdown */}
      <div className="summary-charts-row">
        <div className="surface-card">
          <h3>Status Overview</h3>
          <div className="donut-wrap">
            <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="Status distribution">
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="var(--bg-subtle)"
                strokeWidth="16"
              />
              {totalCat > 0 &&
                donutSegments.map((seg) => (
                  <circle
                    key={seg.key}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="16"
                    strokeDasharray={seg.dasharray}
                    strokeDashoffset={seg.dashoffset}
                    transform="rotate(-90 60 60)"
                  />
                ))}
              <text
                x="60"
                y="64"
                textAnchor="middle"
                fontSize="16"
                fontWeight="700"
                fill="currentColor"
              >
                {totalCat}
              </text>
            </svg>
            <div className="donut-legend">
              {donutSegments.map((seg) => (
                <div key={seg.key} className="donut-legend-item">
                  <span
                    className="legend-swatch"
                    style={{ background: seg.color }}
                  />
                  <span>{seg.label}</span>
                  <strong>{seg.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="surface-card">
          <h3>Priority Breakdown</h3>
          <div className="priority-bars">
            {ISSUE_PRIORITIES.map((p) => {
              const cnt = computed.byPriority[p.key] || 0;
              const pct = Math.round((cnt / maxPriorityCount) * 100);
              return (
                <div key={p.key} className="priority-bar-row">
                  <span className="priority-bar-label">{p.label}</span>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${pct}%`, background: p.color }}
                    />
                  </div>
                  <span className="priority-bar-count">{cnt}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Assignee Workload + Recent Activity */}
      <div className="summary-charts-row">
        <div className="surface-card">
          <h3>Team Workload</h3>
          {computed.workload.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
              No issues yet.
            </div>
          ) : (
            <div className="workload-list">
              {computed.workload.map((w) => (
                <div key={w.key} className="workload-row">
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="avatar avatar-sm">{getInitials(w.label)}</span>
                    <span>{w.label}</span>
                  </div>
                  <strong>{w.count}</strong>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="surface-card">
          <h3>Recent Activity</h3>
          {activity.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
              No recent activity recorded.
            </div>
          ) : (
            <div className="activity-list">
              {activity.slice(0, 8).map((ev) => (
                <div key={ev._id} className="activity-item">
                  <strong>
                    {ev.actor?.fullName || ev.actor?.username || "System"}
                  </strong>{" "}
                  <span>{ev.action}</span>{" "}
                  {ev.task?.issueKey && (
                    <span className="task-key">{ev.task.issueKey}</span>
                  )}{" "}
                  ·{" "}
                  <span style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                    {formatDate(ev.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
