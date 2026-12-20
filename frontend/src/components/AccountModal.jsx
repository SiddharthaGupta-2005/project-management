import React, { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { ThemePicker } from "./ThemePicker.jsx";
import { Modal } from "./Modal.jsx";

export function AccountModal({ onClose }) {
  const { user, api, notify, isDemo, clearLocalSession } = useAuth();
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.changePassword({ oldPassword, newPassword });
      setOldPassword("");
      setNewPassword("");
      if (!isDemo) {
        onClose();
        clearLocalSession(
          "Password updated. Please sign in with your new password.",
          "success"
        );
        return;
      }
      notify("Password updated successfully", "success");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleResendVerification = async () => {
    setResending(true);
    try {
      await api.resendVerification();
      notify("Verification email sent", "success");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setResending(false);
    }
  };

  return (
    <Modal title="Account & Security" onClose={onClose}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "12px 14px",
          background: "var(--bg-canvas)",
          borderRadius: "var(--radius-md)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div>
          <div style={{ fontWeight: 600 }}>
            {user?.fullName || user?.username}
          </div>
          <div style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
            @{user?.username} · {user?.email}
          </div>
        </div>
        <span
          className={`role-badge ${user?.isEmailVerified ? "admin" : ""}`}
        >
          {user?.isEmailVerified ? "Verified" : "Unverified"}
        </span>
      </div>

      {!user?.isEmailVerified && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "10px 12px",
            borderRadius: "var(--radius-sm)",
            background: "var(--status-progress-bg)",
            fontSize: 12.5,
            color: "var(--status-progress)",
          }}
        >
          <span>Your email address isn&apos;t verified yet.</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleResendVerification}
            disabled={resending}
          >
            {resending ? "Sending..." : "Resend link"}
          </button>
        </div>
      )}

      <form
        onSubmit={handleChangePassword}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        <div className="drawer-section-title" style={{ marginBottom: 0 }}>
          Change Password
        </div>
        <div className="field">
          <label className="field-label" htmlFor="old-pwd">
            Current password
          </label>
          <input
            id="old-pwd"
            type="password"
            className="input"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="new-pwd">
            New password
          </label>
          <input
            id="new-pwd"
            type="password"
            className="input"
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Close
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving}
          >
            {saving ? "Updating..." : "Update password"}
          </button>
        </div>
      </form>
      <ThemePicker />
    </Modal>
  );
}
