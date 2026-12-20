import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  canCreateOrEditIssues,
  canDeleteIssue,
  DEFAULT_WORKFLOW_COLUMNS,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_TYPE_LABELS,
  ISSUE_TYPES,
  STATUS_LABELS,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import { SearchIcon } from "./Icons.jsx";
import { Modal } from "./Modal.jsx";
import { IssueTypeIcon, PriorityIcon } from "./RichIcons.jsx";

const JQL_CHIPS = [
  "type = bug AND priority in (high, highest)",
  "assignee = currentUser() AND status != done",
  "points >= 5 ORDER BY priority DESC",
];

const BUILTIN_PRESETS = [
  { id: "my_open", label: "My Open Issues", jql: "assignee = currentUser() AND status != done" },
  { id: "reported", label: "Reported by Me", jql: "reporter = currentUser()" },
  { id: "recent", label: "Recently Updated", jql: "ORDER BY updated DESC" },
];

function getDisplayKey(task) {
  if (task.issueKey) return task.issueKey;
  return `TASK-${[...String(task._id || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9000, 0) + 1000}`;
}

export function IssuesListView({
  projectId,
  project,
  role,
  tasks = [],
  sprints = [],
  members = [],
  onSelectTask,
  onRefresh,
}) {
  const { api, notify } = useAuth();
  const [searchMode, setSearchMode] = useState("basic");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");

  // JQL state
  const [jqlInput, setJqlInput] = useState("");
  const [jqlError, setJqlError] = useState("");
  const [jqlResults, setJqlResults] = useState(null);
  const [runningJql, setRunningJql] = useState(false);

  // Saved filters
  const [savedFilters, setSavedFilters] = useState([]);
  const [showSaveFilter, setShowSaveFilter] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [filterShared, setFilterShared] = useState(false);
  const [savingFilter, setSavingFilter] = useState(false);

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkAction, setBulkAction] = useState("status");
  const [bulkValue, setBulkValue] = useState("");
  const [runningBulk, setRunningBulk] = useState(false);

  const allowEdit = canCreateOrEditIssues(role);
  const allowDelete = canDeleteIssue(role);

  const workflowColumns = useMemo(() => {
    const cols = project?.workflowColumns;
    return Array.isArray(cols) && cols.length > 0
      ? [...cols].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      : DEFAULT_WORKFLOW_COLUMNS;
  }, [project]);

  const columnMap = useMemo(
    () => Object.fromEntries(workflowColumns.map((c) => [c.id, c])),
    [workflowColumns]
  );

  const loadFilters = useCallback(async () => {
    if (typeof api.getFilters !== "function") return;
    try {
      const res = await api.getFilters({ project: projectId });
      setSavedFilters(Array.isArray(res?.data) ? res.data : []);
    } catch {
      // non-fatal
    }
  }, [api, projectId]);

  useEffect(() => {
    loadFilters();
  }, [loadFilters]);

  const runJqlQuery = async (queryText) => {
    const q = (queryText ?? jqlInput).trim();
    if (!q) {
      setJqlResults(null);
      setJqlError("");
      return;
    }
    if (typeof api.searchIssues !== "function") return;
    setRunningJql(true);
    setJqlError("");
    try {
      const res = await api.searchIssues({ projectId, jql: q });
      setJqlResults(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      setJqlError(err.message || "Invalid JQL query");
    } finally {
      setRunningJql(false);
    }
  };

  const displayedTasks = useMemo(() => {
    if (searchMode === "jql" && jqlResults !== null) {
      return jqlResults;
    }
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (typeFilter !== "all" && (t.issueType || "task") !== typeFilter) {
        return false;
      }
      if (priorityFilter !== "all" && (t.priority || "medium") !== priorityFilter) {
        return false;
      }
      if (assigneeFilter !== "all") {
        if (assigneeFilter === "unassigned" && t.assignedTo) return false;
        if (
          assigneeFilter !== "unassigned" &&
          t.assignedTo?._id !== assigneeFilter
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        t.issueKey?.toLowerCase().includes(q) ||
        t.title?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q)
      );
    });
  }, [
    searchMode,
    jqlResults,
    tasks,
    search,
    statusFilter,
    typeFilter,
    priorityFilter,
    assigneeFilter,
  ]);

  const toggleSelectAll = () => {
    if (selectedIds.length === displayedTasks.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(displayedTasks.map((t) => t._id));
    }
  };

  const toggleRow = (taskId) => {
    setSelectedIds((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId]
    );
  };

  const handleApplyBulk = async () => {
    if (!selectedIds.length || typeof api.bulkUpdateTasks !== "function") return;
    if (bulkAction === "delete" && !window.confirm(`Delete ${selectedIds.length} selected issue(s)?`)) {
      return;
    }
    setRunningBulk(true);
    try {
      const payload = { taskIds: selectedIds };
      if (bulkAction === "delete") {
        payload.action = "delete";
      } else {
        payload.action = "update";
        if (bulkAction === "status") payload.updates = { status: bulkValue || workflowColumns[0]?.id };
        else if (bulkAction === "assignee") payload.updates = { assignedTo: bulkValue || null };
        else if (bulkAction === "sprint") payload.updates = { sprint: bulkValue || null };
        else if (bulkAction === "addLabel" && bulkValue.trim()) {
          payload.updates = { addLabel: bulkValue.trim() };
        }
      }
      await api.bulkUpdateTasks(projectId, payload);
      notify(`Updated ${selectedIds.length} issue(s)`, "success");
      setSelectedIds([]);
      setBulkValue("");
      onRefresh?.();
    } catch (err) {
      notify(err.message || "Bulk action failed", "error");
    } finally {
      setRunningBulk(false);
    }
  };

  const handleSaveFilter = async (e) => {
    e.preventDefault();
    if (!filterName.trim() || typeof api.createFilter !== "function") return;
    setSavingFilter(true);
    try {
      await api.createFilter({
        name: filterName.trim(),
        project: projectId,
        jql: searchMode === "jql" ? jqlInput.trim() : "",
        filterParams:
          searchMode === "basic"
            ? { search, statusFilter, typeFilter, priorityFilter, assigneeFilter }
            : {},
        isSharedWithProject: filterShared,
      });
      notify("Filter saved", "success");
      setFilterName("");
      setShowSaveFilter(false);
      loadFilters();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSavingFilter(false);
    }
  };

  const applyPresetOrSaved = (item) => {
    if (item.jql) {
      setSearchMode("jql");
      setJqlInput(item.jql);
      runJqlQuery(item.jql);
    } else if (item.filterParams) {
      setSearchMode("basic");
      setJqlResults(null);
      setSearch(item.filterParams.search || "");
      setStatusFilter(item.filterParams.statusFilter || "all");
      setTypeFilter(item.filterParams.typeFilter || "all");
      setPriorityFilter(item.filterParams.priorityFilter || "all");
      setAssigneeFilter(item.filterParams.assigneeFilter || "all");
    }
  };

  return (
    <div>
      {/* Presets & Saved Filters strip */}
      <div className="filter-presets-strip">
        <span className="filter-strip-label">Filters:</span>
        {BUILTIN_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="filter-chip-btn"
            onClick={() => applyPresetOrSaved(p)}
          >
            {p.label}
          </button>
        ))}
        {savedFilters.map((sf) => (
          <button
            key={sf._id}
            type="button"
            className="filter-chip-btn saved"
            onClick={() => applyPresetOrSaved(sf)}
          >
            ★ {sf.name}
          </button>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="toolbar">
        <div className="toolbar-left" style={{ flex: 1 }}>
          <div className="segmented" role="group" aria-label="Search mode">
            <button
              type="button"
              className={`segmented-btn ${searchMode === "basic" ? "active" : ""}`}
              onClick={() => {
                setSearchMode("basic");
                setJqlResults(null);
                setJqlError("");
              }}
            >
              Basic
            </button>
            <button
              type="button"
              className={`segmented-btn ${searchMode === "jql" ? "active" : ""}`}
              onClick={() => setSearchMode("jql")}
            >
              JQL
            </button>
          </div>

          {searchMode === "basic" ? (
            <>
              <div className="search-box">
                <SearchIcon />
                <input
                  className="input"
                  placeholder="Search issues..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select
                className="select"
                style={{ width: 135, height: 34, fontSize: 13 }}
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                {workflowColumns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 120, height: 34, fontSize: 13 }}
                aria-label="Filter by type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="all">All types</option>
                {ISSUE_TYPES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 125, height: 34, fontSize: 13 }}
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
              >
                <option value="all">All priorities</option>
                {ISSUE_PRIORITIES.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <select
                className="select"
                style={{ width: 140, height: 34, fontSize: 13 }}
                aria-label="Filter by assignee"
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
              >
                <option value="all">All assignees</option>
                <option value="unassigned">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user._id} value={m.user._id}>
                    {m.user.fullName || m.user.username}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runJqlQuery();
              }}
              style={{ display: "flex", gap: 8, flex: 1, minWidth: 260 }}
            >
              <input
                className="input"
                aria-label="JQL query"
                style={{ fontFamily: "var(--font-mono)", fontSize: 12.5 }}
                placeholder="e.g. type = bug AND priority in (high, highest)"
                value={jqlInput}
                onChange={(e) => setJqlInput(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={runningJql}
              >
                {runningJql ? "Searching..." : "Search"}
              </button>
            </form>
          )}
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setShowSaveFilter(true)}
        >
          Save filter
        </button>
      </div>

      {searchMode === "jql" && (
        <div className="jql-helper-row">
          {JQL_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              className="jql-syntax-chip"
              onClick={() => {
                setJqlInput(chip);
                runJqlQuery(chip);
              }}
            >
              {chip}
            </button>
          ))}
          {jqlError && (
            <div className="jql-error-banner" role="alert">
              {jqlError}
            </div>
          )}
        </div>
      )}

      {/* Bulk Action Bar */}
      {allowEdit && selectedIds.length > 0 && (
        <div className="bulk-action-bar">
          <span>
            <strong>{selectedIds.length}</strong> selected
          </span>
          <select
            className="select"
            aria-label="Bulk action"
            style={{ width: 145, height: 30, fontSize: 12.5 }}
            value={bulkAction}
            onChange={(e) => {
              setBulkAction(e.target.value);
              setBulkValue("");
            }}
          >
            <option value="status">Set Status</option>
            <option value="assignee">Set Assignee</option>
            <option value="sprint">Move to Sprint</option>
            <option value="addLabel">Add Label</option>
            {allowDelete && <option value="delete">Delete Issues</option>}
          </select>

          {bulkAction === "status" && (
            <select
              className="select"
              aria-label="Bulk status value"
              style={{ width: 140, height: 30, fontSize: 12.5 }}
              value={bulkValue || workflowColumns[0]?.id || "todo"}
              onChange={(e) => setBulkValue(e.target.value)}
            >
              {workflowColumns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          {bulkAction === "assignee" && (
            <select
              className="select"
              aria-label="Bulk assignee value"
              style={{ width: 150, height: 30, fontSize: 12.5 }}
              value={bulkValue}
              onChange={(e) => setBulkValue(e.target.value)}
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.user._id} value={m.user._id}>
                  {m.user.fullName || m.user.username}
                </option>
              ))}
            </select>
          )}

          {bulkAction === "sprint" && (
            <select
              className="select"
              aria-label="Bulk sprint value"
              style={{ width: 150, height: 30, fontSize: 12.5 }}
              value={bulkValue}
              onChange={(e) => setBulkValue(e.target.value)}
            >
              <option value="">Backlog</option>
              {sprints
                .filter((s) => s.status !== "completed")
                .map((sp) => (
                  <option key={sp._id} value={sp._id}>
                    {sp.name}
                  </option>
                ))}
            </select>
          )}

          {bulkAction === "addLabel" && (
            <input
              className="input"
              style={{ width: 140, height: 30, fontSize: 12.5 }}
              placeholder="Label name..."
              value={bulkValue}
              onChange={(e) => setBulkValue(e.target.value)}
            />
          )}

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleApplyBulk}
            disabled={runningBulk}
          >
            {runningBulk ? "Applying..." : "Apply"}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSelectedIds([])}
          >
            Clear
          </button>
        </div>
      )}

      {displayedTasks.length === 0 ? (
        <div className="empty-state">
          <h3>No issues match this filter</h3>
          <p>Try adjusting your search criteria or JQL query.</p>
        </div>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {allowEdit && (
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all issues"
                      checked={
                        displayedTasks.length > 0 &&
                        selectedIds.length === displayedTasks.length
                      }
                      onChange={toggleSelectAll}
                    />
                  </th>
                )}
                <th>Key</th>
                <th>Summary</th>
                <th>Type</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Points</th>
                <th>Due</th>
                <th>Assignee</th>
              </tr>
            </thead>
            <tbody>
              {displayedTasks.map((task) => {
                const col = columnMap[task.status];
                return (
                  <tr
                    key={task._id}
                    className="clickable"
                    onClick={() => onSelectTask?.(task._id)}
                  >
                    {allowEdit && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${getDisplayKey(task)}`}
                          checked={selectedIds.includes(task._id)}
                          onChange={() => toggleRow(task._id)}
                        />
                      </td>
                    )}
                    <td>
                      <span className="task-key">{getDisplayKey(task)}</span>
                    </td>
                    <td style={{ fontWeight: 600 }}>{task.title}</td>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                        <IssueTypeIcon type={task.issueType || "task"} size={14} />
                        {ISSUE_TYPE_LABELS[task.issueType || "task"] || "Task"}
                      </span>
                    </td>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                        <PriorityIcon priority={task.priority || "medium"} size={14} />
                        {ISSUE_PRIORITY_LABELS[task.priority || "medium"] || "Medium"}
                      </span>
                    </td>
                    <td>
                      <span className={`status-pill ${col?.category || task.status}`}>
                        {col?.name || STATUS_LABELS[task.status] || task.status}
                      </span>
                    </td>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
                      {task.storyPoints ?? "—"}
                    </td>
                    <td style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                      {task.dueDate ? formatDate(task.dueDate) : "—"}
                    </td>
                    <td>
                      {task.assignedTo ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <span className="avatar avatar-sm">
                            {getInitials(
                              task.assignedTo.fullName || task.assignedTo.username
                            )}
                          </span>
                          <span>
                            {task.assignedTo.fullName || task.assignedTo.username}
                          </span>
                        </span>
                      ) : (
                        <span style={{ color: "var(--ink-muted)" }}>Unassigned</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showSaveFilter && (
        <Modal
          title="Save Filter"
          onClose={() => setShowSaveFilter(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowSaveFilter(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="save-filter-form"
                className="btn btn-primary"
                disabled={savingFilter}
              >
                {savingFilter ? "Saving..." : "Save filter"}
              </button>
            </>
          }
        >
          <form
            id="save-filter-form"
            onSubmit={handleSaveFilter}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="field">
              <label className="field-label" htmlFor="filter-name-input">
                Filter name
              </label>
              <input
                id="filter-name-input"
                className="input"
                value={filterName}
                onChange={(e) => setFilterName(e.target.value)}
                placeholder="e.g. High priority bugs"
                required
              />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={filterShared}
                onChange={(e) => setFilterShared(e.target.checked)}
              />
              Share with project members
            </label>
          </form>
        </Modal>
      )}
    </div>
  );
}
