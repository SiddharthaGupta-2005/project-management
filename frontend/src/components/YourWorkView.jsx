import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { STATUS_LABELS } from "../utils/constants.js";
import { formatDate } from "../utils/format.js";
import { IssueTypeIcon, PriorityIcon } from "./RichIcons.jsx";

export function YourWorkView({
  onOpenIssue,
  onSelectProject,
  onOpenFilters,
  onBack,
}) {
  const { api, notify } = useAuth();
  const [data, setData] = useState({
    assignedToMe: [],
    reportedByMe: [],
    watching: [],
    recentProjects: [],
  });
  const [filters, setFilters] = useState([]);
  const [tab, setTab] = useState("assigned");
  const [loading, setLoading] = useState(true);

  const loadYourWork = useCallback(async () => {
    setLoading(true);
    try {
      const [ywRes, fltRes] = await Promise.all([
        typeof api.getYourWork === "function"
          ? api.getYourWork()
          : Promise.resolve({ data: {} }),
        typeof api.getFilters === "function"
          ? api.getFilters().catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] }),
      ]);
      const d = ywRes?.data || {};
      setData({
        assignedToMe: Array.isArray(d.assignedToMe) ? d.assignedToMe : [],
        reportedByMe: Array.isArray(d.reportedByMe) ? d.reportedByMe : [],
        watching: Array.isArray(d.watching) ? d.watching : [],
        recentProjects: Array.isArray(d.recentProjects) ? d.recentProjects : [],
      });
      setFilters(Array.isArray(fltRes?.data) ? fltRes.data : []);
    } catch (err) {
      notify(err.message || "Failed to load Your Work", "error");
    } finally {
      setLoading(false);
    }
  }, [api, notify]);

  useEffect(() => {
    loadYourWork();
  }, [loadYourWork]);

  const activeIssues =
    tab === "assigned"
      ? data.assignedToMe
      : tab === "watching"
        ? data.watching
        : data.reportedByMe;

  return (
    <div className="workspace-content">
      <div className="workspace-header-top" style={{ marginBottom: 16 }}>
        <div>
          <div className="crumbs">Workspace / Your Work</div>
          <h1 style={{ margin: "4px 0 0" }}>Your Work</h1>
        </div>
        {onBack && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
            Back to project
          </button>
        )}
      </div>

      {/* Recent Projects */}
      {data.recentProjects.length > 0 && (
        <section style={{ marginBottom: 20 }}>
          <div className="drawer-section-title">Recent Projects</div>
          <div className="recent-projects-grid">
            {data.recentProjects.map((entry) => {
              const p = entry.project || entry;
              return (
                <button
                  key={p._id}
                  type="button"
                  className="recent-project-card"
                  onClick={() => onSelectProject?.(p._id)}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {p.key && <span className="project-key-badge">{p.key}</span>}
                    <strong>{p.name}</strong>
                  </div>
                  {p.description && (
                    <span className="recent-project-desc">{p.description}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Issue Tabs */}
      <div className="tabs-bar" role="tablist" style={{ marginBottom: 14 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "assigned"}
          className={`tab-btn ${tab === "assigned" ? "active" : ""}`}
          onClick={() => setTab("assigned")}
        >
          Assigned to me <span className="tab-count">{data.assignedToMe.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "watching"}
          className={`tab-btn ${tab === "watching" ? "active" : ""}`}
          onClick={() => setTab("watching")}
        >
          Watching <span className="tab-count">{data.watching.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "reported"}
          className={`tab-btn ${tab === "reported" ? "active" : ""}`}
          onClick={() => setTab("reported")}
        >
          Reported by me <span className="tab-count">{data.reportedByMe.length}</span>
        </button>
      </div>

      {loading ? (
        <div style={{ color: "var(--ink-muted)", padding: 12 }}>
          Loading your issues...
        </div>
      ) : activeIssues.length === 0 ? (
        <div className="empty-state">
          <h3>Nothing here right now</h3>
          <p>Issues assigned to you, watched, or reported by you appear here.</p>
        </div>
      ) : (
        <div className="data-table-wrap" style={{ marginBottom: 20 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Summary</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {activeIssues.map((issue) => (
                <tr
                  key={issue._id}
                  className="clickable"
                  onClick={() => onOpenIssue?.(issue)}
                >
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <IssueTypeIcon type={issue.issueType || "task"} size={14} />
                      <span className="task-key">
                        {issue.issueKey || issue._id.slice(-4)}
                      </span>
                    </span>
                  </td>
                  <td style={{ fontWeight: 600 }}>{issue.title}</td>
                  <td>
                    <PriorityIcon priority={issue.priority || "medium"} size={14} />
                  </td>
                  <td>
                    <span className={`status-pill ${issue.status}`}>
                      {STATUS_LABELS[issue.status] || issue.status}
                    </span>
                  </td>
                  <td style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                    {formatDate(issue.updatedAt || issue.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Saved Filters */}
      {filters.length > 0 && (
        <section>
          <div className="drawer-section-title">Saved Filters</div>
          <div className="filter-presets-strip">
            {filters.map((f) => (
              <button
                key={f._id}
                type="button"
                className="filter-chip-btn saved"
                onClick={() => onOpenFilters?.(f)}
              >
                ★ {f.name}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
