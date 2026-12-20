import React, { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import {
  canManageMembers,
  ROLE_LABELS,
  UserRolesEnum,
} from "../utils/constants.js";
import { formatDate, getInitials } from "../utils/format.js";
import { PlusIcon, TrashIcon } from "./Icons.jsx";
import { Modal } from "./Modal.jsx";

export function MembersView({
  projectId,
  role,
  members,
  onRefresh,
  pagination,
  loadingMore,
  onLoadMore,
}) {
  const { api, user, notify } = useAuth();
  const [showInvite, setShowInvite] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState(UserRolesEnum.MEMBER);
  const [inviting, setInviting] = useState(false);

  const allowMemberMgmt = canManageMembers(role);

  const handleInvite = async (e) => {
    e.preventDefault();
    setInviting(true);
    try {
      await api.addMember(projectId, {
        email: email.trim(),
        role: inviteRole,
      });
      notify("Member added to project", "success");
      setEmail("");
      setInviteRole(UserRolesEnum.MEMBER);
      setShowInvite(false);
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    try {
      await api.updateMemberRole(projectId, userId, { newRole });
      notify("Member role updated", "success");
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleRemove = async (userId, displayName) => {
    if (!window.confirm(`Remove ${displayName} from this project?`)) return;
    try {
      await api.removeMember(projectId, userId);
      notify("Member removed");
      onRefresh();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div style={{ color: "var(--ink-secondary)", fontSize: 13.5 }}>
          {members.length} team {members.length === 1 ? "member" : "members"}{" "}
          with access to this project.
        </div>
        {allowMemberMgmt && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowInvite(true)}
          >
            <PlusIcon /> Add member
          </button>
        )}
      </div>

      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Email</th>
              <th>Role</th>
              <th>Joined</th>
              {allowMemberMgmt && <th style={{ width: 64 }} />}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const memberUser = m.user || {};
              const isSelf = memberUser._id === user?._id;
              return (
                <tr key={memberUser._id}>
                  <td>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      <span className="avatar avatar-sm">
                        {getInitials(
                          memberUser.fullName ||
                            memberUser.username ||
                            memberUser.email
                        )}
                      </span>
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {memberUser.fullName || memberUser.username}
                          {isSelf && (
                            <span
                              style={{
                                marginLeft: 6,
                                fontSize: 11.5,
                                color: "var(--ink-muted)",
                                fontWeight: 400,
                              }}
                            >
                              (You)
                            </span>
                          )}
                        </div>
                        <div
                          style={{ fontSize: 12, color: "var(--ink-muted)" }}
                        >
                          @{memberUser.username}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td style={{ color: "var(--ink-secondary)" }}>
                    {memberUser.email}
                  </td>
                  <td>
                    {allowMemberMgmt && !isSelf ? (
                      <select
                        className="select"
                        style={{ width: 150, height: 32, fontSize: 12.5 }}
                        value={m.role}
                        onChange={(e) =>
                          handleRoleChange(memberUser._id, e.target.value)
                        }
                      >
                        <option value={UserRolesEnum.ADMIN}>Admin</option>
                        <option value={UserRolesEnum.PROJECT_ADMIN}>
                          Project Admin
                        </option>
                        <option value={UserRolesEnum.MEMBER}>Member</option>
                      </select>
                    ) : (
                      <span className={`role-badge ${m.role}`}>
                        {ROLE_LABELS[m.role] || m.role}
                      </span>
                    )}
                  </td>
                  <td style={{ color: "var(--ink-secondary)", fontSize: 13 }}>
                    {formatDate(m.createdAt)}
                  </td>
                  {allowMemberMgmt && (
                    <td>
                      {!isSelf && (
                        <button
                          type="button"
                          className="btn-icon"
                          style={{ color: "var(--danger)" }}
                          onClick={() =>
                            handleRemove(
                              memberUser._id,
                              memberUser.fullName || memberUser.username
                            )
                          }
                          title="Remove member"
                        >
                          <TrashIcon />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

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
              : `Load more members (${members.length} of ${pagination.total})`}
          </button>
        </div>
      )}

      {showInvite && (
        <Modal
          title="Add Project Member"
          onClose={() => setShowInvite(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowInvite(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="invite-member-form"
                className="btn btn-primary"
                disabled={inviting}
              >
                {inviting ? "Adding..." : "Add member"}
              </button>
            </>
          }
        >
          <form
            id="invite-member-form"
            onSubmit={handleInvite}
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <div className="field">
              <label className="field-label" htmlFor="invite-email">
                User email address
              </label>
              <input
                id="invite-email"
                type="email"
                className="input"
                placeholder="teammate@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="invite-role">
                Project role
              </label>
              <select
                id="invite-role"
                className="select"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
              >
                <option value={UserRolesEnum.MEMBER}>
                  Member — View tasks/notes, complete subtasks
                </option>
                <option value={UserRolesEnum.PROJECT_ADMIN}>
                  Project Admin — Manage tasks &amp; subtasks
                </option>
                <option value={UserRolesEnum.ADMIN}>
                  Admin — Full project &amp; member control
                </option>
              </select>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
