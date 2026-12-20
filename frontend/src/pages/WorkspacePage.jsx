import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { setDemoUserRole } from "../api/demoData.js";
import {
  canManageProject,
  ROLE_LABELS,
  UserRolesEnum,
} from "../utils/constants.js";
import { Sidebar } from "../components/Sidebar.jsx";
import { TasksView } from "../components/TasksView.jsx";
import { BacklogView } from "../components/BacklogView.jsx";
import { IssuesListView } from "../components/IssuesListView.jsx";
import { ReleasesView } from "../components/ReleasesView.jsx";
import { ComponentsView } from "../components/ComponentsView.jsx";
import { GlobalSearchPage } from "../components/GlobalSearchPage.jsx";
import { YourWorkView } from "../components/YourWorkView.jsx";
import { NotificationsPopover } from "../components/NotificationsPopover.jsx";
import { SummaryView } from "../components/SummaryView.jsx";
import { TimelineView } from "../components/TimelineView.jsx";
import { ReportsView } from "../components/ReportsView.jsx";
import { TaskDetailDrawer } from "../components/TaskDetailDrawer.jsx";
import { NotesView } from "../components/NotesView.jsx";
import { MembersView } from "../components/MembersView.jsx";
import { ProjectSettingsView } from "../components/ProjectSettingsView.jsx";
import { AccountModal } from "../components/AccountModal.jsx";
import { Modal } from "../components/Modal.jsx";
import { PlusIcon, SearchIcon } from "../components/Icons.jsx";

const PAGE_LIMIT = 50;

function mergeUniqueBy(existing, incoming, getKey) {
  const seen = new Set(existing.map(getKey));
  const merged = [...existing];
  for (const item of incoming) {
    const key = getKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

export function WorkspacePage({ initialRoute = null }) {
  const { api, isDemo, notify } = useAuth();

  const [projects, setProjects] = useState([]);
  const [projectsPagination, setProjectsPagination] = useState(null);
  const [loadingMoreProjects, setLoadingMoreProjects] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState(
    initialRoute?.projectId || null
  );
  const [activeTab, setActiveTab] = useState("tasks");
  const [apiHealth, setApiHealth] = useState("ok");

  const [tasks, setTasks] = useState([]);
  const [tasksPagination, setTasksPagination] = useState(null);
  const [loadingMoreTasks, setLoadingMoreTasks] = useState(false);
  const [notes, setNotes] = useState([]);
  const [notesPagination, setNotesPagination] = useState(null);
  const [loadingMoreNotes, setLoadingMoreNotes] = useState(false);
  const [members, setMembers] = useState([]);
  const [membersPagination, setMembersPagination] = useState(null);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [sprints, setSprints] = useState([]);
  const [components, setComponents] = useState([]);
  const [versions, setVersions] = useState([]);
  const [showGlobalSearch, setShowGlobalSearch] = useState(
    initialRoute?.section === "filters"
  );
  const [showYourWork, setShowYourWork] = useState(
    initialRoute?.section === "your_work"
  );
  const [pendingIssueKey, setPendingIssueKey] = useState(
    initialRoute?.issueKey || null
  );
  const [drawerTaskId, setDrawerTaskId] = useState(null);
  const [loadingProjectData, setLoadingProjectData] = useState(false);

  const projectsRequestIdRef = useRef(0);
  const projectRequestIdRef = useRef(0);

  const [showNewProject, setShowNewProject] = useState(false);
  const [newProjName, setNewProjName] = useState("");
  const [newProjDesc, setNewProjDesc] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [showAccount, setShowAccount] = useState(false);

  const loadProjects = useCallback(async () => {
    const requestId = ++projectsRequestIdRef.current;
    try {
      const res = await api.getProjects({ page: 1, limit: PAGE_LIMIT });
      if (requestId !== projectsRequestIdRef.current) return;
      const list = res.data || [];
      setProjects(list);
      setProjectsPagination(res.pagination || null);
      setSelectedProjectId((current) => {
        if (current && list.some((p) => p.project._id === current)) {
          return current;
        }
        return list[0]?.project._id || null;
      });
    } catch (err) {
      if (requestId === projectsRequestIdRef.current) {
        notify(err.message, "error");
      }
    }
  }, [api, notify]);

  const loadMoreProjects = useCallback(async () => {
    if (!projectsPagination?.hasNextPage || loadingMoreProjects) return;
    const requestId = projectsRequestIdRef.current;
    const nextPage = (projectsPagination.page || 1) + 1;
    setLoadingMoreProjects(true);
    try {
      const res = await api.getProjects({ page: nextPage, limit: PAGE_LIMIT });
      if (requestId !== projectsRequestIdRef.current) return;
      setProjects((prev) =>
        mergeUniqueBy(prev, res.data || [], (p) => p.project._id)
      );
      setProjectsPagination(res.pagination || null);
    } catch (err) {
      if (requestId === projectsRequestIdRef.current) {
        notify(err.message, "error");
      }
    } finally {
      if (requestId === projectsRequestIdRef.current) {
        setLoadingMoreProjects(false);
      }
    }
  }, [api, notify, projectsPagination, loadingMoreProjects]);

  const loadProjectResources = useCallback(
    async (projectId) => {
      const requestId = ++projectRequestIdRef.current;
      if (!projectId) {
        setTasks([]);
        setNotes([]);
        setMembers([]);
        setSprints([]);
        setComponents([]);
        setVersions([]);
        setTasksPagination(null);
        setNotesPagination(null);
        setMembersPagination(null);
        setLoadingProjectData(false);
        return;
      }
      setTasks([]);
      setNotes([]);
      setMembers([]);
      setSprints([]);
      setComponents([]);
      setVersions([]);
      setTasksPagination(null);
      setNotesPagination(null);
      setMembersPagination(null);
      setLoadingProjectData(true);
      try {
        const [tasksRes, notesRes, membersRes, sprintsRes, compsRes, versRes] =
          await Promise.all([
            api.getTasks(projectId, { page: 1, limit: PAGE_LIMIT }),
            api.getNotes(projectId, { page: 1, limit: PAGE_LIMIT }),
            api.getMembers(projectId, { page: 1, limit: PAGE_LIMIT }),
            typeof api.getSprints === "function"
              ? api.getSprints(projectId).catch(() => ({ data: [] }))
              : Promise.resolve({ data: [] }),
            typeof api.getComponents === "function"
              ? api.getComponents(projectId).catch(() => ({ data: [] }))
              : Promise.resolve({ data: [] }),
            typeof api.getVersions === "function"
              ? api.getVersions(projectId).catch(() => ({ data: [] }))
              : Promise.resolve({ data: [] }),
          ]);
        if (requestId !== projectRequestIdRef.current) return;
        setTasks(tasksRes.data || []);
        setTasksPagination(tasksRes.pagination || null);
        setNotes(notesRes.data || []);
        setNotesPagination(notesRes.pagination || null);
        setMembers(membersRes.data || []);
        setMembersPagination(membersRes.pagination || null);
        setSprints(Array.isArray(sprintsRes?.data) ? sprintsRes.data : []);
        setComponents(Array.isArray(compsRes?.data) ? compsRes.data : []);
        setVersions(Array.isArray(versRes?.data) ? versRes.data : []);
      } catch (err) {
        if (requestId === projectRequestIdRef.current) {
          notify(err.message, "error");
        }
      } finally {
        if (requestId === projectRequestIdRef.current) {
          setLoadingProjectData(false);
        }
      }
    },
    [api, notify]
  );

  const loadMoreTasks = useCallback(async () => {
    if (!selectedProjectId || !tasksPagination?.hasNextPage || loadingMoreTasks) {
      return;
    }
    const requestId = projectRequestIdRef.current;
    const nextPage = (tasksPagination.page || 1) + 1;
    setLoadingMoreTasks(true);
    try {
      const res = await api.getTasks(selectedProjectId, {
        page: nextPage,
        limit: PAGE_LIMIT,
      });
      if (requestId !== projectRequestIdRef.current) return;
      setTasks((prev) => mergeUniqueBy(prev, res.data || [], (t) => t._id));
      setTasksPagination(res.pagination || null);
    } catch (err) {
      if (requestId === projectRequestIdRef.current) {
        notify(err.message, "error");
      }
    } finally {
      if (requestId === projectRequestIdRef.current) {
        setLoadingMoreTasks(false);
      }
    }
  }, [api, notify, selectedProjectId, tasksPagination, loadingMoreTasks]);

  const loadMoreNotes = useCallback(async () => {
    if (!selectedProjectId || !notesPagination?.hasNextPage || loadingMoreNotes) {
      return;
    }
    const requestId = projectRequestIdRef.current;
    const nextPage = (notesPagination.page || 1) + 1;
    setLoadingMoreNotes(true);
    try {
      const res = await api.getNotes(selectedProjectId, {
        page: nextPage,
        limit: PAGE_LIMIT,
      });
      if (requestId !== projectRequestIdRef.current) return;
      setNotes((prev) => mergeUniqueBy(prev, res.data || [], (n) => n._id));
      setNotesPagination(res.pagination || null);
    } catch (err) {
      if (requestId === projectRequestIdRef.current) {
        notify(err.message, "error");
      }
    } finally {
      if (requestId === projectRequestIdRef.current) {
        setLoadingMoreNotes(false);
      }
    }
  }, [api, notify, selectedProjectId, notesPagination, loadingMoreNotes]);

  const loadMoreMembers = useCallback(async () => {
    if (
      !selectedProjectId ||
      !membersPagination?.hasNextPage ||
      loadingMoreMembers
    ) {
      return;
    }
    const requestId = projectRequestIdRef.current;
    const nextPage = (membersPagination.page || 1) + 1;
    setLoadingMoreMembers(true);
    try {
      const res = await api.getMembers(selectedProjectId, {
        page: nextPage,
        limit: PAGE_LIMIT,
      });
      if (requestId !== projectRequestIdRef.current) return;
      setMembers((prev) =>
        mergeUniqueBy(prev, res.data || [], (m) => m.user?._id || m._id)
      );
      setMembersPagination(res.pagination || null);
    } catch (err) {
      if (requestId === projectRequestIdRef.current) {
        notify(err.message, "error");
      }
    } finally {
      if (requestId === projectRequestIdRef.current) {
        setLoadingMoreMembers(false);
      }
    }
  }, [api, notify, selectedProjectId, membersPagination, loadingMoreMembers]);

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

  // Resolve deep-linked issueKey once tasks load
  useEffect(() => {
    if (!pendingIssueKey || tasks.length === 0) return;
    const match = tasks.find(
      (t) => t.issueKey === pendingIssueKey || t._id === pendingIssueKey
    );
    if (match) {
      setDrawerTaskId(match._id);
      setPendingIssueKey(null);
    }
  }, [pendingIssueKey, tasks]);

  const syncUrl = useCallback((path) => {
    if (typeof window === "undefined") return;
    if (window.location.pathname !== path) {
      window.history.pushState({}, "", path);
    }
  }, []);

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
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className={`btn btn-secondary btn-sm ${showYourWork ? "active" : ""}`}
            onClick={() => {
              const next = !showYourWork;
              setShowYourWork(next);
              setShowGlobalSearch(false);
              if (next) syncUrl("/your-work");
              else if (selectedProjectId) syncUrl(`/projects/${selectedProjectId}`);
            }}
          >
            Your Work
          </button>
          <button
            type="button"
            className={`btn btn-secondary btn-sm ${showGlobalSearch ? "active" : ""}`}
            onClick={() => {
              const next = !showGlobalSearch;
              setShowGlobalSearch(next);
              setShowYourWork(false);
              if (next) syncUrl("/filters");
              else if (selectedProjectId) syncUrl(`/projects/${selectedProjectId}`);
            }}
          >
            <SearchIcon /> Search Issues
          </button>
          <NotificationsPopover
            onNavigateNotification={(n) => {
              const pId = typeof n.project === "object" ? n.project?._id : n.project;
              const tId = typeof n.task === "object" ? n.task?._id : n.task;
              setShowYourWork(false);
              setShowGlobalSearch(false);
              if (pId) setSelectedProjectId(pId);
              if (tId) setDrawerTaskId(tId);
              else if (n.issueKey) setPendingIssueKey(n.issueKey);
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowNewProject(true)}
          >
            New project
          </button>
        </div>
      </header>
      <Sidebar
        projects={projects}
        selectedProjectId={selectedProjectId}
        onSelectProject={(id) => {
          setShowGlobalSearch(false);
          setShowYourWork(false);
          setSelectedProjectId(id);
          setActiveTab("tasks");
          syncUrl(`/projects/${id}`);
        }}
        onNewProject={() => setShowNewProject(true)}
        onOpenAccount={() => setShowAccount(true)}
        apiHealth={apiHealth}
        pagination={projectsPagination}
        loadingMore={loadingMoreProjects}
        onLoadMore={loadMoreProjects}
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

        {showYourWork ? (
          <YourWorkView
            onBack={() => {
              setShowYourWork(false);
              if (selectedProjectId) syncUrl(`/projects/${selectedProjectId}`);
            }}
            onSelectProject={(id) => {
              setShowYourWork(false);
              setSelectedProjectId(id);
              setActiveTab("tasks");
              syncUrl(`/projects/${id}`);
            }}
            onOpenFilters={() => {
              setShowYourWork(false);
              setShowGlobalSearch(true);
              syncUrl("/filters");
            }}
            onOpenIssue={(issue) => {
              const pId =
                typeof issue.project === "object"
                  ? issue.project?._id
                  : issue.project;
              if (pId) setSelectedProjectId(pId);
              setShowYourWork(false);
              setDrawerTaskId(issue._id);
              if (pId && issue.issueKey) {
                syncUrl(`/projects/${pId}/issues/${issue.issueKey}`);
              }
            }}
          />
        ) : showGlobalSearch ? (
          <GlobalSearchPage
            onBack={() => {
              setShowGlobalSearch(false);
              if (selectedProjectId) syncUrl(`/projects/${selectedProjectId}`);
            }}
            onOpenIssue={(issue) => {
              const pId =
                typeof issue.project === "object"
                  ? issue.project?._id
                  : issue.project;
              if (pId) setSelectedProjectId(pId);
              setShowGlobalSearch(false);
              setDrawerTaskId(issue._id);
              if (pId && issue.issueKey) {
                syncUrl(`/projects/${pId}/issues/${issue.issueKey}`);
              }
            }}
          />
        ) : !currentProject ? (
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
                    {currentProject.key && (
                      <span className="project-key-badge">
                        {currentProject.key}
                      </span>
                    )}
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
                  aria-selected={activeTab === "summary"}
                  className={`tab-btn ${activeTab === "summary" ? "active" : ""}`}
                  onClick={() => setActiveTab("summary")}
                >
                  Summary
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "tasks"}
                  className={`tab-btn ${activeTab === "tasks" ? "active" : ""}`}
                  onClick={() => setActiveTab("tasks")}
                >
                  Tasks{" "}
                  <span className="tab-count">
                    {tasksPagination?.total ?? tasks.length}
                  </span>
                </button>
                {currentProject.projectType !== "kanban" && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "backlog"}
                    className={`tab-btn ${activeTab === "backlog" ? "active" : ""}`}
                    onClick={() => setActiveTab("backlog")}
                  >
                    Backlog
                  </button>
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "list"}
                  className={`tab-btn ${activeTab === "list" ? "active" : ""}`}
                  onClick={() => setActiveTab("list")}
                >
                  List
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "timeline"}
                  className={`tab-btn ${activeTab === "timeline" ? "active" : ""}`}
                  onClick={() => setActiveTab("timeline")}
                >
                  Timeline
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "reports"}
                  className={`tab-btn ${activeTab === "reports" ? "active" : ""}`}
                  onClick={() => setActiveTab("reports")}
                >
                  Reports
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "releases"}
                  className={`tab-btn ${activeTab === "releases" ? "active" : ""}`}
                  onClick={() => setActiveTab("releases")}
                >
                  Releases{" "}
                  <span className="tab-count">{versions.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "components"}
                  className={`tab-btn ${activeTab === "components" ? "active" : ""}`}
                  onClick={() => setActiveTab("components")}
                >
                  Components{" "}
                  <span className="tab-count">{components.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "notes"}
                  className={`tab-btn ${activeTab === "notes" ? "active" : ""}`}
                  onClick={() => setActiveTab("notes")}
                >
                  Notes{" "}
                  <span className="tab-count">
                    {notesPagination?.total ?? notes.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "members"}
                  className={`tab-btn ${activeTab === "members" ? "active" : ""}`}
                  onClick={() => setActiveTab("members")}
                >
                  Members{" "}
                  <span className="tab-count">
                    {membersPagination?.total ?? members.length}
                  </span>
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
                  {activeTab === "summary" && (
                    <SummaryView
                      projectId={currentProject._id}
                      project={currentProject}
                      tasks={tasks}
                    />
                  )}
                  {activeTab === "tasks" && (
                    <TasksView
                      projectId={currentProject._id}
                      project={currentProject}
                      role={currentRole}
                      tasks={tasks}
                      sprints={sprints}
                      components={components}
                      versions={versions}
                      members={members}
                      onRefresh={() => loadProjectResources(currentProject._id)}
                      pagination={tasksPagination}
                      loadingMore={loadingMoreTasks}
                      onLoadMore={loadMoreTasks}
                    />
                  )}
                  {activeTab === "backlog" && (
                    <BacklogView
                      projectId={currentProject._id}
                      project={currentProject}
                      role={currentRole}
                      tasks={tasks}
                      sprints={sprints}
                      members={members}
                      onRefresh={() => loadProjectResources(currentProject._id)}
                      onSelectTask={(id) => setDrawerTaskId(id)}
                    />
                  )}
                  {activeTab === "list" && (
                    <IssuesListView
                      projectId={currentProject._id}
                      project={currentProject}
                      role={currentRole}
                      tasks={tasks}
                      sprints={sprints}
                      members={members}
                      onRefresh={() => loadProjectResources(currentProject._id)}
                      onSelectTask={(id) => setDrawerTaskId(id)}
                    />
                  )}
                  {activeTab === "timeline" && (
                    <TimelineView
                      projectId={currentProject._id}
                      project={currentProject}
                      role={currentRole}
                      tasks={tasks}
                      sprints={sprints}
                      onSelectTask={(id) => setDrawerTaskId(id)}
                      onRefresh={() => loadProjectResources(currentProject._id)}
                    />
                  )}
                  {activeTab === "reports" && (
                    <ReportsView
                      projectId={currentProject._id}
                      project={currentProject}
                      sprints={sprints}
                    />
                  )}
                  {activeTab === "releases" && (
                    <ReleasesView
                      projectId={currentProject._id}
                      project={currentProject}
                      role={currentRole}
                      versions={versions}
                      tasks={tasks}
                      onRefresh={() => loadProjectResources(currentProject._id)}
                      onSelectTask={(id) => setDrawerTaskId(id)}
                    />
                  )}
                  {activeTab === "components" && (
                    <ComponentsView
                      projectId={currentProject._id}
                      role={currentRole}
                      components={components}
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
                      pagination={notesPagination}
                      loadingMore={loadingMoreNotes}
                      onLoadMore={loadMoreNotes}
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
                      pagination={membersPagination}
                      loadingMore={loadingMoreMembers}
                      onLoadMore={loadMoreMembers}
                    />
                  )}
                  {activeTab === "settings" && allowSettings && (
                    <ProjectSettingsView
                      project={currentProject}
                      onUpdated={async () => {
                        await loadProjects();
                        await loadProjectResources(currentProject._id);
                      }}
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

      {drawerTaskId && currentProject && (
        <TaskDetailDrawer
          projectId={currentProject._id}
          project={currentProject}
          allTasks={tasks}
          sprints={sprints}
          components={components}
          versions={versions}
          taskId={drawerTaskId}
          role={currentRole}
          members={members}
          onClose={() => setDrawerTaskId(null)}
          onSelectTask={(nextId) => setDrawerTaskId(nextId)}
          onChanged={() => loadProjectResources(currentProject._id)}
        />
      )}
    </div>
  );
}
