import React, { useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  canManageVersionsAndComponents,
  DEFAULT_WORKFLOW_COLUMNS,
} from "../utils/constants.js";
import { formatDate } from "../utils/format.js";
import { PlusIcon, TrashIcon } from "./Icons.jsx";
import { Modal } from "./Modal.jsx";

export function ReleasesView({
  projectId,
  project,
  role,
  versions = [],
  tasks = [],
  onRefresh,
  onSelectTask,
}) {
  const { api, notify } = useAuth();
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedVersionId, setExpandedVersionId] = useState(null);

  // Create / Edit modal
  const [showModal, setShowModal] = useState(false);
  const [editingVersion, setEditingVersion] = useState(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [releaseDate, setReleaseDate] = useState("");
  const [saving, setSaving] = useState(false);

  // Release modal
  const [releaseTarget, setReleaseTarget] = useState(null);
  const [moveToVersionId, setMoveToVersionId] = useState("");
  const [releasing, setReleasing] = useState(false);

  const allowManage = canManageVersionsAndComponents(role);

  const categoryByStatus = useMemo(() => {
    const cols =
      Array.isArray(project?.workflowColumns) &&
      project.workflowColumns.length > 0
        ? project.workflowColumns
        : DEFAULT_WORKFLOW_COLUMNS;
    return Object.fromEntries(cols.map((c) => [c.id, c.category]));
  }, [project]);

  const versionIssuesMap = useMemo(() => {
    const map = {};
    for (const v of versions) {
      map[v._id] = { issues: [], todo: 0, in_progress: 0, done: 0 };
    }
    for (const t of tasks) {
      const fvs = Array.isArray(t.fixVersions) ? t.fixVersions : [];
      for (const fv of fvs) {
        const vId = typeof fv === "object" ? fv._id : fv;
        if (map[vId]) {
          map[vId].issues.push(t);
          const cat = categoryByStatus[t.status] || "todo";
          map[vId][cat] = (map[vId][cat] || 0) + 1;
        }
      }
    }
    return map;
  }, [versions, tasks, categoryByStatus]);

  const filteredVersions = useMemo(() => {
    if (statusFilter === "all") return versions;
    return versions.filter((v) => v.status === statusFilter);
  }, [versions, statusFilter]);

  const openCreate = () => {
    setEditingVersion(null);
    setName("");
    setDescription("");
    setStartDate("");
    setReleaseDate("");
    setShowModal(true);
  };

  const openEdit = (v) => {
    setEditingVersion(v);
    setName(v.name || "");
    setDescription(v.description || "");
    setStartDate(v.startDate ? new Date(v.startDate).toISOString().slice(0, 10) : "");
    setReleaseDate(v.releaseDate ? new Date(v.releaseDate).toISOString().slice(0, 10) : "");
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        startDate: startDate || null,
        releaseDate: releaseDate || null,
      };
      if (editingVersion) {
        await api.updateVersion(projectId, editingVersion._id, payload);
        notify("Version updated", "success");
      } else {
        await api.createVersion(projectId, payload);
        notify("Version created", "success");
      }
      setShowModal(false);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleRelease = async (e) => {
    e.preventDefault();
    if (!releaseTarget) return;
    setReleasing(true);
    try {
      await api.releaseVersion(projectId, releaseTarget._id, {
        moveIncompleteToVersionId: moveToVersionId || null,
      });
      notify(`${releaseTarget.name} released`, "success");
      setReleaseTarget(null);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setReleasing(false);
    }
  };

  const handleDelete = async (v) => {
    if (!window.confirm(`Delete version ${v.name}?`)) return;
    try {
      await api.deleteVersion(projectId, v._id);
      notify("Version deleted");
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Version status filter">
          {["all", "unreleased", "released", "archived"].map((st) => (
            <button
              key={st}
              type="button"
              className={`segmented-btn ${statusFilter === st ? "active" : ""}`}
              onClick={() => setStatusFilter(st)}
            >
              {st === "all" ? "All" : st[0].toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>

        {allowManage && (
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            <PlusIcon /> Create version
          </button>
        )}
      </div>

      {filteredVersions.length === 0 ? (
        <div className="empty-state">
          <h3>No versions found</h3>
          <p>Track software releases and fix versions for this project.</p>
        </div>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Version</th>
                <th>Status</th>
                <th>Progress</th>
                <th>Start</th>
                <th>Release</th>
                {allowManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {filteredVersions.map((v) => {
                const stats = versionIssuesMap[v._id] || {
                  issues: [],
                  todo: 0,
                  in_progress: 0,
                  done: 0,
                };
                const total = stats.issues.length;
                const donePct = total > 0 ? Math.round((stats.done / total) * 100) : 0;
                const isExpanded = expandedVersionId === v._id;

                return (
                  <React.Fragment key={v._id}>
                    <tr>
                      <td>
                        <button
                          type="button"
                          className="crumb-link"
                          style={{ fontWeight: 600 }}
                          onClick={() =>
                            setExpandedVersionId(isExpanded ? null : v._id)
                          }
                        >
                          {v.name} ({total})
                        </button>
                        {v.description && (
                          <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                            {v.description}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`version-status-pill ${v.status}`}>
                          {v.status}
                        </span>
                      </td>
                      <td style={{ minWidth: 160 }}>
                        <div className="progress-track">
                          <div
                            className="progress-fill"
                            style={{ width: `${donePct}%` }}
                          />
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginTop: 3 }}>
                          {stats.done}/{total} done
                        </div>
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {v.startDate ? formatDate(v.startDate) : "—"}
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {v.releaseDate ? formatDate(v.releaseDate) : "—"}
                      </td>
                      {allowManage && (
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            {v.status === "unreleased" && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => {
                                  setReleaseTarget(v);
                                  setMoveToVersionId("");
                                }}
                              >
                                Release
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openEdit(v)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              aria-label={`Delete ${v.name}`}
                              onClick={() => handleDelete(v)}
                            >
                              <TrashIcon size={13} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={allowManage ? 6 : 5} style={{ background: "var(--bg-canvas)" }}>
                          {stats.issues.length === 0 ? (
                            <span style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                              No issues assigned to this version.
                            </span>
                          ) : (
                            <div className="linked-issues-list">
                              {stats.issues.map((issue) => (
                                <div
                                  key={issue._id}
                                  className="linked-issue-row clickable"
                                  onClick={() => onSelectTask?.(issue._id)}
                                >
                                  <span className="task-key">
                                    {issue.issueKey || issue._id.slice(-4)}
                                  </span>
                                  <span>{issue.title}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <Modal
          title={editingVersion ? `Edit ${editingVersion.name}` : "Create Version"}
          onClose={() => setShowModal(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowModal(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="version-form"
                className="btn btn-primary"
                disabled={saving}
              >
                {saving ? "Saving..." : "Save version"}
              </button>
            </>
          }
        >
          <form
            id="version-form"
            onSubmit={handleSave}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="field">
              <label className="field-label" htmlFor="version-name">
                Version name
              </label>
              <input
                id="version-name"
                className="input"
                placeholder="e.g. v2.1.0"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="version-desc">
                Description
              </label>
              <textarea
                id="version-desc"
                className="textarea"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="field">
                <label className="field-label" htmlFor="version-start">
                  Start date
                </label>
                <input
                  id="version-start"
                  type="date"
                  className="input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="version-release">
                  Release date
                </label>
                <input
                  id="version-release"
                  type="date"
                  className="input"
                  value={releaseDate}
                  onChange={(e) => setReleaseDate(e.target.value)}
                />
              </div>
            </div>
          </form>
        </Modal>
      )}

      {releaseTarget && (
        <Modal
          title={`Release ${releaseTarget.name}`}
          onClose={() => setReleaseTarget(null)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setReleaseTarget(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="release-version-form"
                className="btn btn-primary"
                disabled={releasing}
              >
                {releasing ? "Releasing..." : "Confirm release"}
              </button>
            </>
          }
        >
          <form id="release-version-form" onSubmit={handleRelease}>
            <div className="field">
              <label className="field-label" htmlFor="roll-version">
                Move unresolved issues to
              </label>
              <select
                id="roll-version"
                className="select"
                value={moveToVersionId}
                onChange={(e) => setMoveToVersionId(e.target.value)}
              >
                <option value="">Keep in {releaseTarget.name}</option>
                {versions
                  .filter(
                    (v) =>
                      v._id !== releaseTarget._id && v.status === "unreleased"
                  )
                  .map((v) => (
                    <option key={v._id} value={v._id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
