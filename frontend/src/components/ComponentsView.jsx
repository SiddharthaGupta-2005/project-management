import React, { useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { canManageVersionsAndComponents } from "../utils/constants.js";
import { getInitials } from "../utils/format.js";
import { PlusIcon, TrashIcon } from "./Icons.jsx";
import { Modal } from "./Modal.jsx";

const DEFAULT_ASSIGNEE_LABELS = {
  project_default: "Project Default",
  component_lead: "Component Lead",
  unassigned: "Unassigned",
};

export function ComponentsView({
  projectId,
  role,
  components = [],
  tasks = [],
  members = [],
  onRefresh,
}) {
  const { api, notify } = useAuth();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [lead, setLead] = useState("");
  const [defaultAssigneeType, setDefaultAssigneeType] = useState("project_default");
  const [saving, setSaving] = useState(false);

  const allowManage = canManageVersionsAndComponents(role);

  const issueCounts = useMemo(() => {
    const map = {};
    for (const t of tasks) {
      const comps = Array.isArray(t.components) ? t.components : [];
      for (const c of comps) {
        const cId = typeof c === "object" ? c._id : c;
        map[cId] = (map[cId] || 0) + 1;
      }
    }
    return map;
  }, [tasks]);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setLead("");
    setDefaultAssigneeType("project_default");
    setShowModal(true);
  };

  const openEdit = (comp) => {
    setEditing(comp);
    setName(comp.name || "");
    setDescription(comp.description || "");
    setLead(typeof comp.lead === "object" ? comp.lead?._id || "" : comp.lead || "");
    setDefaultAssigneeType(comp.defaultAssigneeType || "project_default");
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        lead: lead || null,
        defaultAssigneeType,
      };
      if (editing) {
        await api.updateComponent(projectId, editing._id, payload);
        notify("Component updated", "success");
      } else {
        await api.createComponent(projectId, payload);
        notify("Component created", "success");
      }
      setShowModal(false);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (comp) => {
    if (!window.confirm(`Delete component ${comp.name}?`)) return;
    try {
      await api.deleteComponent(projectId, comp._id);
      notify("Component deleted");
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-left">
          <span style={{ fontSize: 13.5, color: "var(--ink-secondary)" }}>
            {components.length} component(s)
          </span>
        </div>
        {allowManage && (
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            <PlusIcon /> Create component
          </button>
        )}
      </div>

      {components.length === 0 ? (
        <div className="empty-state">
          <h3>No components yet</h3>
          <p>Group issues into subsystems or modules with dedicated leads.</p>
        </div>
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Description</th>
                <th>Lead</th>
                <th>Default Assignee</th>
                <th>Issues</th>
                {allowManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {components.map((comp) => (
                <tr key={comp._id}>
                  <td style={{ fontWeight: 600 }}>{comp.name}</td>
                  <td style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
                    {comp.description || "—"}
                  </td>
                  <td>
                    {comp.lead ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span className="avatar avatar-sm">
                          {getInitials(comp.lead.fullName || comp.lead.username)}
                        </span>
                        <span>{comp.lead.fullName || comp.lead.username}</span>
                      </span>
                    ) : (
                      <span style={{ color: "var(--ink-muted)" }}>None</span>
                    )}
                  </td>
                  <td style={{ fontSize: 12.5 }}>
                    {DEFAULT_ASSIGNEE_LABELS[comp.defaultAssigneeType] ||
                      comp.defaultAssigneeType}
                  </td>
                  <td style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
                    {issueCounts[comp._id] || 0}
                  </td>
                  {allowManage && (
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEdit(comp)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          aria-label={`Delete ${comp.name}`}
                          onClick={() => handleDelete(comp)}
                        >
                          <TrashIcon size={13} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <Modal
          title={editing ? `Edit ${editing.name}` : "Create Component"}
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
                form="component-form"
                className="btn btn-primary"
                disabled={saving}
              >
                {saving ? "Saving..." : "Save component"}
              </button>
            </>
          }
        >
          <form
            id="component-form"
            onSubmit={handleSave}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div className="field">
              <label className="field-label" htmlFor="comp-name">
                Component name
              </label>
              <input
                id="comp-name"
                className="input"
                placeholder="e.g. Auth & Security"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="comp-desc">
                Description
              </label>
              <textarea
                id="comp-desc"
                className="textarea"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="comp-lead">
                Component lead
              </label>
              <select
                id="comp-lead"
                className="select"
                value={lead}
                onChange={(e) => setLead(e.target.value)}
              >
                <option value="">None</option>
                {members.map((m) => (
                  <option key={m.user._id} value={m.user._id}>
                    {m.user.fullName || m.user.username}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="comp-default-assignee">
                Default assignee
              </label>
              <select
                id="comp-default-assignee"
                className="select"
                value={defaultAssigneeType}
                onChange={(e) => setDefaultAssigneeType(e.target.value)}
              >
                <option value="project_default">Project Default</option>
                <option value="component_lead">Component Lead</option>
                <option value="unassigned">Unassigned</option>
              </select>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
