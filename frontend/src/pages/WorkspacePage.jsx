import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { setDemoUserRole } from "../api/demoData.js";
import {
  canManageProject,
  ROLE_LABELS,
  UserRolesEnum,
} from "../utils/constants.js";
import { Sidebar } from "../components/Sidebar.jsx";
import { TasksView } from "../components/TasksView.jsx";
import { NotesView } from "../components/NotesView.jsx";
import { MembersView } from "../components/MembersView.jsx";
import { ProjectSettingsView } from "../components/ProjectSettingsView.jsx";
import { AccountModal } from "../components/AccountModal.jsx";
import { Modal } from "../components/Modal.jsx";
import { PlusIcon } from "../components/Icons.jsx";

export function WorkspacePage() {
  const { api, isDemo, notify } = useAuth();

  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [activeTab, setActiveTab] = useState("tasks");
  const [apiHealth, setApiHealth] = useState("ok");

  const [tasks, setTasks] = useState([]);
  const [notes, setNotes] = useState([]);
  const [members, setMembers] = useState([]);
  const [loadingProjectData, setLoadingProjectData] = useState(false);

  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjName, setNewProjName] = useState("");
  const [newProjDesc, setNewProjDesc] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [showAccount, setShowAccount] = useState(false);

  const loadProjects = useCallback(async () => {
    try {
      const res = await api.getProjects();
      const list = res.data || [];
      setProjects(list);
      setSelectedProjectId((current) => {
        if (current && list.some((p) => p.project._id === current)) {
          return current;
        }
        return list[0]?.project._id || null;
      });
    } catch (err) {
      notify(err.message, "error");
    }
  }, [api, notify]);

  const loadProjectResources = useCallback(
    async (projectId) => {
      if (!projectId) {
        setTasks([]);
        setNotes([]);
        setMembers([]);
        return;
      }
      setLoadingProjectData(true);
      try {
        const [tasksRes, notesRes, membersRes] = await Promise.all([
          api.getTasks(projectId),
          api.getNotes(projectId),
          api.getMembers(projectId),
        ]);
        setTasks(tasksRes.data || []);
        setNotes(notesRes.data || []);
        setMembers(membersRes.data || []);
      } catch (err) {
        notify(err.message, "error");
      } finally {
        setLoadingProjectData(false);
      }
    },
    [api, notify]
  );

  useEffect(() => {
    loadProjects();
    api
      .healthCheck()
      .then(() => setApiHealth("ok"))
      .catch(() => setApiHealth("offline"));
  }, [loadProjects, api]);

  useEffect(() => {
    loadProjectResources(selectedProjectId);
  }, [selectedProjectId, loadProjectResources]);

  const currentEntry = projects.find(
    (p) => p.project._id === selectedProjectId
  );
  const currentProject = currentEntry?.project || null;
  const currentRole = currentEntry?.role || UserRolesEnum.MEMBER;
  const allowSettings = canManageProject(currentRole);

  useEffect(() => {
    if (activeTab === "settings" && !allowSettings) {
      setActiveTab("tasks");
    }
  }, [activeTab, allowSettings]);

  const handleCreateProject = async (e) => {
    e.preventDefault();
    setCreatingProject(true);
    try {
      const res = await api.createProject({
        name: newProjName.trim(),
        description: newProjDesc.trim(),
      });
      notify("Project created", "success");
      setNewProjName("");
      setNewProjDesc("");
      setShowNewProject(false);
      await loadProjects();
      if (res?.data?._id) {
        setSelectedProjectId(res.data._id);
        setActiveTab("tasks");
      }
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setCreatingProject(false);
    }
  };

  const handleDemoRoleSwitch = async (nextRole) => {
    if (!selectedProjectId) return;
    setDemoUserRole(selectedProjectId, nextRole);
    await loadProjects();
    await loadProjectResources(selectedProjectId);
    notify(`Switched demo role to ${ROLE_LABELS[nextRole]}`);
  };

  return (
    <div className="workspace-shell">
      <header className="topbar">
        <div className="brand-mark">
          <span className="brand-mark-badge">P</span>
          <span>Project Camp</span>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNewProject(true)}>
          New project
        </button>
      </header>
      <Sidebar
        projects={projects}
        selectedProjectId={selectedProjectId}
        onSelectProject={(id) => {
          setSelectedProjectId(id);
          setActiveTab("tasks");
        }}
        onNewProject={() => setShowNewProject(true)}
        onOpenAccount={() => setShowAccount(true)}
        apiHealth={apiHealth}
      />

      <main className="main-pane">
        {isDemo && currentProject && (
          <div className="demo-strip">
            <span>
              Demo mode. View as:
            </span>
            <div className="demo-role-switcher">
              {Object.values(UserRolesEnum).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`demo-role-btn ${currentRole === r ? "active" : ""}`}
                  onClick={() => handleDemoRoleSwitch(r)}
                >
                  {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
          </div>
        )}

        {!currentProject ? (
          <div className="workspace-content">
            <div className="empty-state" style={{ marginTop: 40 }}>
              <h3>Welcome to Project Camp</h3>
              <p>
                Create your first project to organize tasks, subtasks, notes,
                and team roles.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowNewProject(true)}
              >
                <PlusIcon /> Create project
              </button>
            </div>
          </div>
        ) : (
          <>
            <header className="workspace-header">
              <div className="workspace-header-top">
                <div>
                  <div className="crumbs">Projects / {currentProject.name}</div>
                  <div className="project-title-row">
                    <h1>{currentProject.name}</h1>
                    <span className={`role-badge ${currentRole}`}>
                      {ROLE_LABELS[currentRole] || currentRole}
                    </span>
                  </div>
                  {currentProject.description && (
                    <p className="project-desc">{currentProject.description}</p>
                  )}
                </div>
              </div>

              <div className="tabs-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "tasks"}
                  className={`tab-btn ${activeTab === "tasks" ? "active" : ""}`}
                  onClick={() => setActiveTab("tasks")}
                >
                  Tasks <span className="tab-count">{tasks.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "notes"}
                  className={`tab-btn ${activeTab === "notes" ? "active" : ""}`}
                  onClick={() => setActiveTab("notes")}
                >
                  Notes <span className="tab-count">{notes.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "members"}
                  className={`tab-btn ${activeTab === "members" ? "active" : ""}`}
                  onClick={() => setActiveTab("members")}
                >
                  Members <span className="tab-count">{members.length}</span>
                </button>
                {allowSettings && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "settings"}
                    className={`tab-btn ${
                      activeTab === "settings" ? "active" : ""
                    }`}
                    onClick={() => setActiveTab("settings")}
                  >
                    Settings
                  </button>
                )}
              </div>
            </header>

            <div className="workspace-content">
              {loadingProjectData ? (
                <div style={{ color: "var(--ink-muted)", padding: 12 }}>
                  Loading workspace...
                </div>
              ) : (
                <>
                  {activeTab === "tasks" && (
                    <TasksView
                      projectId={currentProject._id}
                      role={currentRole}
                      tasks={tasks}
                      members={members}
                      onRefresh={() => loadProjectResources(currentProject._id)}
                    />
                  )}
                  {activeTab === "notes" && (
                    <NotesView
                      projectId={currentProject._id}
                      role={currentRole}
                      notes={notes}
                      onRefresh={() => loadProjectResources(currentProject._id)}
                    />
                  )}
                  {activeTab === "members" && (
                    <MembersView
                      projectId={currentProject._id}
                      role={currentRole}
                      members={members}
                      onRefresh={async () => {
                        await loadProjectResources(currentProject._id);
                        await loadProjects();
                      }}
                    />
                  )}
                  {activeTab === "settings" && allowSettings && (
                    <ProjectSettingsView
                      project={currentProject}
                      onUpdated={loadProjects}
                      onDeleted={() => {
                        setSelectedProjectId(null);
                        loadProjects();
                      }}
                    />
                  )}
                </>
              )}
            </div>
          </>
        )}
      </main>

      {showNewProject && (
        <Modal
          title="Create Project"
          onClose={() => setShowNewProject(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowNewProject(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="new-project-form"
                className="btn btn-primary"
                disabled={creatingProject}
              >
                {creatingProject ? "Creating..." : "Create project"}
              </button>
            </>
          }
        >
          <form
            id="new-project-form"
            onSubmit={handleCreateProject}
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <div className="field">
              <label className="field-label" htmlFor="new-proj-name">
                Project name
              </label>
              <input
                id="new-proj-name"
                className="input"
                placeholder="e.g. Mobile Checkout Redesign"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="new-proj-desc">
                Description
              </label>
              <textarea
                id="new-proj-desc"
                className="textarea"
                placeholder="What is this project trying to accomplish?"
                value={newProjDesc}
                onChange={(e) => setNewProjDesc(e.target.value)}
              />
            </div>
          </form>
        </Modal>
      )}

      {showAccount && <AccountModal onClose={() => setShowAccount(false)} />}
    </div>
  );
}
