import React, { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { canManageNotes } from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import { EditIcon, PlusIcon, TrashIcon } from "./Icons.jsx";
import { Modal } from "./Modal.jsx";

export function NotesView({
  projectId,
  role,
  notes,
  onRefresh,
  pagination,
  loadingMore,
  onLoadMore,
}) {
  const { api, notify } = useAuth();
  const [editingNote, setEditingNote] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);

  const allowNotesCrud = canManageNotes(role);

  const openCreate = () => {
    setEditingNote(null);
    setContent("");
    setShowModal(true);
  };

  const openEdit = (note) => {
    setEditingNote(note);
    setContent(note.content || "");
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingNote) {
        await api.updateNote(projectId, editingNote._id, {
          content: content.trim(),
        });
        notify("Note updated", "success");
      } else {
        await api.createNote(projectId, { content: content.trim() });
        notify("Note added", "success");
      }
      setShowModal(false);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (noteId) => {
    if (!window.confirm("Delete this project note?")) return;
    try {
      await api.deleteNote(projectId, noteId);
      notify("Note deleted");
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div style={{ color: "var(--ink-secondary)", fontSize: 13.5 }}>
          Shared project decisions, architecture notes, and release checklists.
        </div>
        {allowNotesCrud && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={openCreate}
          >
            <PlusIcon /> New note
          </button>
        )}
      </div>

      {notes.length === 0 ? (
        <div className="empty-state">
          <h3>No project notes yet</h3>
          <p>
            {allowNotesCrud
              ? "Add a note to document key project context for your team."
              : "Project Admins and Members can read notes published by the project Admin."}
          </p>
          {allowNotesCrud && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={openCreate}
            >
              <PlusIcon /> Write first note
            </button>
          )}
        </div>
      ) : (
        <div className="notes-grid">
          {notes.map((note) => (
            <article key={note._id} className="note-card">
              <p className="note-body">{note.content}</p>
              <div className="note-footer">
                <div
                  style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
                >
                  <span className="avatar avatar-sm">
                    {getInitials(
                      note.createdBy?.fullName || note.createdBy?.username
                    )}
                  </span>
                  <span>
                    {note.createdBy?.fullName || note.createdBy?.username} ·{" "}
                    {formatDate(note.createdAt)}
                  </span>
                </div>
                {allowNotesCrud && (
                  <div style={{ display: "inline-flex", gap: 4 }}>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{ width: 28, height: 28 }}
                      onClick={() => openEdit(note)}
                      title="Edit note"
                    >
                      <EditIcon />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      style={{
                        width: 28,
                        height: 28,
                        color: "var(--danger)",
                      }}
                      onClick={() => handleDelete(note._id)}
                      title="Delete note"
                    >
                      <TrashIcon />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {pagination?.hasNextPage && onLoadMore && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onLoadMore}
            disabled={loadingMore}
          >
            {loadingMore
              ? "Loading..."
              : `Load more notes (${notes.length} of ${pagination.total})`}
          </button>
        </div>
      )}

      {showModal && (
        <Modal
          title={editingNote ? "Edit Project Note" : "New Project Note"}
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
                form="note-form"
                className="btn btn-primary"
                disabled={saving}
              >
                {saving
                  ? "Saving..."
                  : editingNote
                    ? "Save changes"
                    : "Publish note"}
              </button>
            </>
          }
        >
          <form id="note-form" onSubmit={handleSubmit}>
            <div className="field">
              <label className="field-label" htmlFor="note-content">
                Note content
              </label>
              <textarea
                id="note-content"
                className="textarea"
                style={{ minHeight: 160 }}
                placeholder="Write a concise update, spec note, or checklist..."
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
              />
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
