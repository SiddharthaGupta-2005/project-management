import React, { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  DEFAULT_WORKFLOW_COLUMNS,
  PROJECT_TYPES,
  STATUS_CATEGORIES,
} from "../utils/constants.js";
import { Modal } from "./Modal.jsx";
import { ThemePicker } from "./ThemePicker.jsx";

function slugifyColumnId(name, existingIds) {
  const base =
    String(name || "col")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "col";
  let candidate = base;
  let counter = 2;
  while (existingIds.has(candidate)) {
    candidate = `${base}_${counter++}`;
  }
  return candidate;
}

export function ProjectSettingsView({ project, onUpdated, onDeleted }) {
  const { api, notify } = useAuth();
  const [name, setName] = useState(project.name || "");
  const [description, setDescription] = useState(project.description || "");
  const [projectType, setProjectType] = useState(
    project.projectType || "scrum"
  );
  const [saving, setSaving] = useState(false);

  // Workflow columns editor
  const [columns, setColumns] = useState(() =>
    Array.isArray(project.workflowColumns) && project.workflowColumns.length > 0
      ? [...project.workflowColumns].sort(
          (a, b) => (a.order ?? 0) - (b.order ?? 0)
        )
      : DEFAULT_WORKFLOW_COLUMNS.map((c) => ({ ...c }))
  );
  const [newColName, setNewColName] = useState("");
  const [newColCategory, setNewColCategory] = useState("in_progress");
  const [fallbackStatus, setFallbackStatus] = useState("");
  const [savingWorkflow, setSavingWorkflow] = useState(false);

  // Labels manager
  const [labels, setLabels] = useState(
    Array.isArray(project.labels) ? project.labels : []
  );
  const [newLabel, setNewLabel] = useState("");
  const [savingLabels, setSavingLabels] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(project.name || "");
    setDescription(project.description || "");
    setProjectType(project.projectType || "scrum");
    setColumns(
      Array.isArray(project.workflowColumns) &&
        project.workflowColumns.length > 0
        ? [...project.workflowColumns].sort(
            (a, b) => (a.order ?? 0) - (b.order ?? 0)
          )
        : DEFAULT_WORKFLOW_COLUMNS.map((c) => ({ ...c }))
    );
    setLabels(Array.isArray(project.labels) ? project.labels : []);
    setFallbackStatus("");
  }, [project]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { name, description };
      if (project.projectType || projectType !== "scrum") {
        payload.projectType = projectType;
      }
      await api.updateProject(project._id, payload);
      notify("Project updated", "success");
      onUpdated();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleAddColumn = () => {
    const trimmed = newColName.trim();
    if (!trimmed) return;
    const ids = new Set(columns.map((c) => c.id));
    const id = slugifyColumnId(trimmed, ids);
    setColumns((prev) => [
      ...prev,
      {
        id,
        name: trimmed,
        category: newColCategory,
        wipLimit: null,
        order: prev.length,
      },
    ]);
    setNewColName("");
  };

  const handleMoveColumn = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= columns.length) return;
    setColumns((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next.map((c, idx) => ({ ...c, order: idx }));
    });
  };

  const handleRemoveColumn = (index) => {
    if (columns.length <= 1) return;
    const remaining = columns.filter((_, i) => i !== index);
    if (!fallbackStatus || !remaining.some((c) => c.id === fallbackStatus)) {
      setFallbackStatus(remaining[0]?.id || "");
    }
    setColumns(remaining.map((c, idx) => ({ ...c, order: idx })));
  };

  const handleSaveWorkflow = async () => {
    if (typeof api.updateWorkflow !== "function") return;
    setSavingWorkflow(true);
    try {
      const payload = {
        workflowColumns: columns.map((c, idx) => ({
          id: c.id,
          name: c.name.trim() || c.id,
          category: c.category || "in_progress",
          wipLimit:
            c.wipLimit === "" || c.wipLimit === null || c.wipLimit === undefined
              ? null
              : Number(c.wipLimit),
          order: idx,
        })),
      };
      if (fallbackStatus) {
        payload.fallbackStatus = fallbackStatus;
      }
      await api.updateWorkflow(project._id, payload);
      notify("Workflow updated", "success");
      setFallbackStatus("");
      onUpdated();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSavingWorkflow(false);
    }
  };

  const handleAddLabel = (e) => {
    e.preventDefault();
    const trimmed = newLabel.trim();
    if (!trimmed) return;
    if (!labels.includes(trimmed)) {
      setLabels((prev) => [...prev, trimmed]);
    }
    setNewLabel("");
  };

  const handleSaveLabels = async () => {
    if (typeof api.updateLabels !== "function") return;
    setSavingLabels(true);
    try {
      await api.updateLabels(project._id, { labels });
      notify("Labels updated", "success");
      onUpdated();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSavingLabels(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.deleteProject(project._id);
      notify("Project deleted");
      setConfirmDelete(false);
      onDeleted();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <ThemePicker />

      <div className="surface-card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 4,
          }}
        >
          <h3 style={{ margin: 0 }}>Project Details</h3>
          {project.key && (
            <span className="project-key-badge" title="Project Key">
              {project.key}
            </span>
          )}
        </div>
        <p>Update the project name, methodology, and summary visible to all team members.</p>
        <form
          onSubmit={handleSave}
          style={{ display: "flex", flexDirection: "column", gap: 16 }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "2fr 1fr",
              gap: 12,
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="proj-name">
                Project name
              </label>
              <input
                id="proj-name"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="proj-type">
                Project type
              </label>
              <select
                id="proj-type"
                className="select"
                value={projectType}
                onChange={(e) => setProjectType(e.target.value)}
              >
                {PROJECT_TYPES.map((pt) => (
                  <option key={pt.key} value={pt.key}>
                    {pt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="proj-desc">
              Description
            </label>
            <textarea
              id="proj-desc"
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </div>

      {/* Workflow Column Editor */}
      <div className="surface-card">
        <h3>Workflow Columns</h3>
        <p>
          Customize board columns, map each to a status category, and set
          optional WIP limits.
        </p>

        <div className="workflow-editor-list">
          {columns.map((col, idx) => (
            <div key={col.id} className="workflow-editor-row">
              <input
                className="input"
                aria-label={`Column ${idx + 1} name`}
                value={col.name}
                onChange={(e) =>
                  setColumns((prev) =>
                    prev.map((c, i) =>
                      i === idx ? { ...c, name: e.target.value } : c
                    )
                  )
                }
              />
              <select
                className="select"
                aria-label={`Column ${idx + 1} category`}
                value={col.category}
                onChange={(e) =>
                  setColumns((prev) =>
                    prev.map((c, i) =>
                      i === idx ? { ...c, category: e.target.value } : c
                    )
                  )
                }
              >
                {STATUS_CATEGORIES.map((cat) => (
                  <option key={cat.key} value={cat.key}>
                    {cat.label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="1"
                className="input"
                aria-label={`Column ${idx + 1} WIP limit`}
                placeholder="WIP"
                value={col.wipLimit ?? ""}
                onChange={(e) =>
                  setColumns((prev) =>
                    prev.map((c, i) =>
                      i === idx
                        ? {
                            ...c,
                            wipLimit:
                              e.target.value === ""
                                ? null
                                : Number(e.target.value),
                          }
                        : c
                    )
                  )
                }
              />
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={`Move ${col.name} up`}
                  disabled={idx === 0}
                  onClick={() => handleMoveColumn(idx, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={`Move ${col.name} down`}
                  disabled={idx === columns.length - 1}
                  onClick={() => handleMoveColumn(idx, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={`Remove ${col.name}`}
                  disabled={columns.length <= 1}
                  onClick={() => handleRemoveColumn(idx)}
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>

        {fallbackStatus && (
          <div className="field" style={{ marginTop: 12 }}>
            <label className="field-label" htmlFor="wf-fallback">
              Migrate removed column issues to
            </label>
            <select
              id="wf-fallback"
              className="select"
              value={fallbackStatus}
              onChange={(e) => setFallbackStatus(e.target.value)}
            >
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div
          style={{
            display: "flex",
            gap: 8,
            marginTop: 12,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <input
            className="input"
            style={{ flex: 1, minWidth: 160 }}
            placeholder="New column name..."
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
          />
          <select
            className="select"
            aria-label="New column category"
            style={{ width: 150 }}
            value={newColCategory}
            onChange={(e) => setNewColCategory(e.target.value)}
          >
            {STATUS_CATEGORIES.map((cat) => (
              <option key={cat.key} value={cat.key}>
                {cat.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleAddColumn}
          >
            Add column
          </button>
        </div>

        <div style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSaveWorkflow}
            disabled={savingWorkflow}
          >
            {savingWorkflow ? "Saving workflow..." : "Save workflow"}
          </button>
        </div>
      </div>

      {/* Labels Catalog */}
      <div className="surface-card">
        <h3>Labels</h3>
        <p>Manage reusable labels for issues in this project.</p>
        <div className="labels-chip-list" style={{ marginBottom: 10 }}>
          {labels.length === 0 ? (
            <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>
              No labels configured yet.
            </span>
          ) : (
            labels.map((lbl) => (
              <span key={lbl} className="label-chip">
                {lbl}
                <button
                  type="button"
                  className="chip-remove"
                  aria-label={`Delete label ${lbl}`}
                  onClick={() =>
                    setLabels((prev) => prev.filter((l) => l !== lbl))
                  }
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        <form onSubmit={handleAddLabel} style={{ display: "flex", gap: 8 }}>
          <input
            className="input"
            placeholder="Add project label..."
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary btn-sm">
            Add label
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSaveLabels}
            disabled={savingLabels}
          >
            {savingLabels ? "Saving..." : "Save labels"}
          </button>
        </form>
      </div>

      <div className="surface-card danger-card">
        <h3 style={{ color: "var(--danger)" }}>Delete Project</h3>
        <p>
          Permanently removes this project along with its tasks, subtasks,
          notes, and team memberships. This action cannot be undone.
        </p>
        <button
          type="button"
          className="btn btn-danger-outline"
          onClick={() => setConfirmDelete(true)}
        >
          Delete project
        </button>
      </div>

      {confirmDelete && (
        <Modal
          title="Delete project?"
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmDelete(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDelete}
                disabled={deleting}
              >
                {deleting ? "Deleting..." : "Confirm delete"}
              </button>
            </>
          }
        >
          <p style={{ margin: 0, color: "var(--ink-secondary)" }}>
            Are you sure you want to delete <strong>{project.name}</strong>? All
            tasks, subtasks, and notes inside it will be permanently removed.
          </p>
        </Modal>
      )}
    </div>
  );
}
