import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_TYPES,
  STATUS_LABELS,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import { Modal } from "./Modal.jsx";
import { IssueTypeIcon, PriorityIcon } from "./RichIcons.jsx";

const PRESETS = [
  { id: "my_open", label: "My Open Issues", jql: "assignee = currentUser() AND status != done" },
  { id: "reported", label: "Reported by Me", jql: "reporter = currentUser()" },
  { id: "recent", label: "Recently Updated", jql: "ORDER BY updated DESC" },
];

export function GlobalSearchPage({ onOpenIssue, onBack }) {
  const { api, notify } = useAuth();
  const [mode, setMode] = useState("basic");
  const [search, setSearch] = useState("");
  const [issueType, setIssueType] = useState("");
  const [priority, setPriority] = useState("");
  const [jql, setJql] = useState("");
  const [jqlError, setJqlError] = useState("");
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(false);

  const [savedFilters, setSavedFilters] = useState([]);
  const [showSave, setShowSave] = useState(false);
  const [filterName, setFilterName] = useState("");

  const runSearch = useCallback(
    async (overrideParams = null) => {
      if (typeof api.searchIssues !== "function") return;
      setLoading(true);
      setJqlError("");
      try {
        const params =
          overrideParams ||
          (mode === "jql"
            ? { jql: jql.trim() }
            : { search: search.trim(), issueType, priority });
        const res = await api.searchIssues(params);
        setIssues(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (mode === "jql" || overrideParams?.jql) {
          setJqlError(err.message || "Invalid JQL");
        } else {
          notify(err.message, "error");
        }
      } finally {
        setLoading(false);
      }
    },
    [api, mode, jql, search, issueType, priority, notify]
  );

  const loadFilters = useCallback(async () => {
    if (typeof api.getFilters !== "function") return;
    try {
      const res = await api.getFilters();
      setSavedFilters(Array.isArray(res?.data) ? res.data : []);
    } catch {
      // ignore
    }
  }, [api]);

  useEffect(() => {
    runSearch({});
    loadFilters();
  }, [loadFilters]);

  const handleSaveFilter = async (e) => {
    e.preventDefault();
    if (!filterName.trim() || typeof api.createFilter !== "function") return;
    try {
      await api.createFilter({
        name: filterName.trim(),
        jql: mode === "jql" ? jql.trim() : "",
        filterParams: mode === "basic" ? { search, issueType, priority } : {},
      });
      notify("Filter saved", "success");
      setFilterName("");
      setShowSave(false);
      loadFilters();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  return (
    <div className="workspace-content">
      <div className="workspace-header-top" style={{ marginBottom: 16 }}>
        <div>
          <div className="crumbs">Workspace / Global Issue Search</div>
          <h1 style={{ margin: "4px 0 0" }}>Search Issues</h1>
        </div>
        {onBack && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
            Back to project
          </button>
        )}
      </div>

      <div className="filter-presets-strip">
        <span className="filter-strip-label">Presets:</span>
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="filter-chip-btn"
            onClick={() => {
              setMode("jql");
              setJql(p.jql);
              runSearch({ jql: p.jql });
            }}
          >
            {p.label}
          </button>
        ))}
        {savedFilters.map((sf) => (
          <button
            key={sf._id}
            type="button"
            className="filter-chip-btn saved"
            onClick={() => {
              if (sf.jql) {
                setMode("jql");
                setJql(sf.jql);
                runSearch({ jql: sf.jql });
              } else {
                setMode("basic");
                runSearch(sf.filterParams || {});
              }
            }}
          >
            ★ {sf.name}
          </button>
        ))}
      </div>

      <div className="toolbar">
        <div className="toolbar-left" style={{ flex: 1 }}>
          <div className="segmented" role="group" aria-label="Global search mode">
            <button
              type="button"
              className={`segmented-btn ${mode === "basic" ? "active" : ""}`}
              onClick={() => setMode("basic")}
            >
              Basic
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === "jql" ? "active" : ""}`}
              onClick={() => setMode("jql")}
            >
              JQL
            </button>
          </div>

          {mode === "basic" ? (
            <>
              <input
                className="input"
                style={{ width: 220 }}
                placeholder="Search across all projects..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="select"
                style={{ width: 130 }}
                aria-label="Global type filter"
                value={issueType}
                onChange={(e) => setIssueType(e.target.value)}
              >
                <option value="">All types</option>
                {ISSUE_TYPES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 135 }}
                aria-label="Global priority filter"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="">All priorities</option>
                {ISSUE_PRIORITIES.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => runSearch()}
              >
                Search
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch();
              }}
              style={{ display: "flex", gap: 8, flex: 1 }}
            >
              <input
                className="input"
                aria-label="Global JQL query"
                style={{ fontFamily: "var(--font-mono)", fontSize: 12.5 }}
                placeholder="type = bug AND priority in (high, highest)"
                value={jql}
                onChange={(e) => setJql(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm">
                Run JQL
              </button>
            </form>
          )}
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setShowSave(true)}
        >
          Save filter
        </button>
      </div>

      {jqlError && (
        <div className="jql-error-banner" role="alert" style={{ marginBottom: 12 }}>
          {jqlError}
        </div>
      )}

      {loading ? (
        <div style={{ color: "var(--ink-muted)", padding: 12 }}>Searching...</div>
      ) : issues.length === 0 ? (
        <div className="empty-state">
          <h3>No matching issues</h3>
          <p>Try a broader query or another preset.</p>
        </div>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Summary</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Assignee</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => (
                <tr
                  key={issue._id}
                  className="clickable"
                  onClick={() => onOpenIssue?.(issue)}
                >
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <IssueTypeIcon type={issue.issueType || "task"} size={14} />
                      <span className="task-key">{issue.issueKey || issue._id.slice(-4)}</span>
                    </span>
                  </td>
                  <td style={{ fontWeight: 600 }}>{issue.title}</td>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5 }}>
                      <PriorityIcon priority={issue.priority || "medium"} size={14} />
                      {ISSUE_PRIORITY_LABELS[issue.priority || "medium"]}
                    </span>
                  </td>
                  <td>
                    <span className={`status-pill ${issue.status}`}>
                      {STATUS_LABELS[issue.status] || issue.status}
                    </span>
                  </td>
                  <td>
                    {issue.assignedTo ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span className="avatar avatar-sm">
                          {getInitials(
                            issue.assignedTo.fullName || issue.assignedTo.username
                          )}
                        </span>
                        <span>
                          {issue.assignedTo.fullName || issue.assignedTo.username}
                        </span>
                      </span>
                    ) : (
                      <span style={{ color: "var(--ink-muted)" }}>Unassigned</span>
                    )}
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

      {showSave && (
        <Modal
          title="Save Global Filter"
          onClose={() => setShowSave(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowSave(false)}
              >
                Cancel
              </button>
              <button type="submit" form="global-save-filter" className="btn btn-primary">
                Save
              </button>
            </>
          }
        >
          <form id="global-save-filter" onSubmit={handleSaveFilter}>
            <div className="field">
              <label className="field-label" htmlFor="global-filter-name">
                Filter name
              </label>
              <input
                id="global-filter-name"
                className="input"
                value={filterName}
                onChange={(e) => setFilterName(e.target.value)}
                required
              />
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
