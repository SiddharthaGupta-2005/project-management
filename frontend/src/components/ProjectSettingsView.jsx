import React, { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { ThemePicker } from "./ThemePicker.jsx";
import { Modal } from "./Modal.jsx";

export function ProjectSettingsView({ project, onUpdated, onDeleted }) {
  const { api, notify } = useAuth();
  const [name, setName] = useState(project.name || "");
  const [description, setDescription] = useState(project.description || "");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(project.name || "");
    setDescription(project.description || "");
  }, [project]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateProject(project._id, { name, description });
      notify("Project updated", "success");
      onUpdated();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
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
        <h3>Project Details</h3>
        <p>Update the project name and summary visible to all team members.</p>
        <form
          onSubmit={handleSave}
          style={{ display: "flex", flexDirection: "column", gap: 16 }}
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
