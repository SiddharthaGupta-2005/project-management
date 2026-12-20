import React from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { getInitials } from "../utils/format.js";
import { LogOutIcon, PlusIcon } from "./Icons.jsx";

export function Sidebar({
  projects,
  selectedProjectId,
  onSelectProject,
  onNewProject,
  onOpenAccount,
  apiHealth,
  pagination,
  loadingMore,
  onLoadMore,
}) {
  const { user, isDemo, logout } = useAuth();

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="sidebar-header">
          <div className="brand-mark">
            <span className="brand-mark-badge">P</span>
            <span>Project Camp</span>
          </div>
        </div>

        <div className="sidebar-section-label">
          <span>Projects</span>
          <button
            type="button"
            className="btn-icon"
            style={{ width: 24, height: 24 }}
            onClick={onNewProject}
            title="New project"
            aria-label="Create project"
          >
            <PlusIcon size={14} />
          </button>
        </div>

        <nav className="project-list" aria-label="Projects">
          {projects.length === 0 ? (
            <div
              style={{
                padding: "10px 8px",
                fontSize: 12.5,
                color: "var(--ink-muted)",
              }}
            >
              No projects yet. Create one to get started.
            </div>
          ) : (
            projects.map((item, index) => {
              const proj = item.project;
              const isActive = proj._id === selectedProjectId;
              return (
                <button
                  key={proj._id}
                  type="button"
                  className={`project-nav-item ${isActive ? "active" : ""}`}
                  onClick={() => onSelectProject(proj._id)}
                >
                  <span
                    className="project-glyph"
                    aria-hidden="true"
                    style={{
                      // colour by list position so neighbours differ
                      background: ["#5b45c2", "#0f766e", "#b45309", "#be185d", "#3f6212"][index % 5],
                    }}
                  >
                    {proj.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="project-nav-name">{proj.name}</span>
                  <span className="project-nav-count" title="Members">
                    {proj.members ?? 1}
                  </span>
                </button>
              );
            })
          )}
          {pagination?.hasNextPage && onLoadMore && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ marginTop: 8, width: "100%" }}
              onClick={onLoadMore}
              disabled={loadingMore}
            >
              {loadingMore
                ? "Loading..."
                : `Load more (${projects.length} of ${pagination.total})`}
            </button>
          )}
        </nav>
      </div>

      <div className="sidebar-bottom">
        <div className="health-pill">
          <span>
            <span
              className={`health-dot ${
                isDemo ? "demo" : apiHealth === "ok" ? "ok" : "offline"
              }`}
            />
            {isDemo
              ? "Demo workspace"
              : apiHealth === "ok"
                ? "API connected"
                : "API unreachable"}
          </span>
        </div>

        <div className="user-tile">
          <button
            type="button"
            className="user-tile-btn"
            onClick={onOpenAccount}
            title="Account settings"
          >
            <span className="avatar avatar-sage">
              {getInitials(user?.fullName || user?.username || user?.email)}
            </span>
            <div className="user-meta">
              <div className="user-name">
                {user?.fullName || user?.username}
              </div>
              <div className="user-sub">{user?.email}</div>
            </div>
          </button>
          <button
            type="button"
            className="btn-icon"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOutIcon />
          </button>
        </div>
      </div>
    </aside>
  );
}
