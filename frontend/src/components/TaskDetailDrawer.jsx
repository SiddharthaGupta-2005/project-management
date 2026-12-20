import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { fetchAttachmentBlob } from "../api/client.js";
import {
  canCreateOrEditIssues,
  canDeleteIssue,
  canManageSubtaskStructure,
  DEFAULT_WORKFLOW_COLUMNS,
  ISSUE_PRIORITIES,
  ISSUE_TYPES,
  LINK_TYPES,
  STATUS_LABELS,
  UserRolesEnum,
} from "../utils/constants.js";
import {
  formatDate,
  formatDurationMinutes,
  formatFileSize,
  getFileNameFromUrl,
  getInitials,
  parseDurationToMinutes,
} from "../utils/format.js";
import {
  CloseIcon,
  ExternalIcon,
  PlusIcon,
  TrashIcon,
} from "./Icons.jsx";
import { MarkdownContent } from "./MarkdownContent.jsx";
import { IssueTypeIcon, PriorityIcon } from "./RichIcons.jsx";

function toDateInputValue(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function getRawFilenameFromUrl(url = "") {
  const clean = String(url).split(/[?#]/)[0];
  return clean.split("/").pop() || "";
}

export function TaskDetailDrawer({
  projectId,
  project,
  allTasks = [],
  sprints = [],
  components = [],
  versions = [],
  taskId,
  role,
  members = [],
  onClose,
  onSelectTask,
  onChanged,
}) {
  const { api, user: currentUser, notify, isDemo } = useAuth();
  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(true);
  const [openingUrl, setOpeningUrl] = useState("");

  // Editable fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [descTab, setDescTab] = useState("edit");
  const [status, setStatus] = useState("todo");
  const [issueType, setIssueType] = useState("task");
  const [priority, setPriority] = useState("medium");
  const [assignedTo, setAssignedTo] = useState("");
  const [epicId, setEpicId] = useState("");
  const [storyPoints, setStoryPoints] = useState("");
  const [labels, setLabels] = useState([]);
  const [labelInput, setLabelInput] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [sprintId, setSprintId] = useState("");
  const [selectedComponents, setSelectedComponents] = useState([]);
  const [selectedFixVersions, setSelectedFixVersions] = useState([]);
  const [savingTask, setSavingTask] = useState(false);

  // Worklogs
  const [worklogs, setWorklogs] = useState([]);
  const [loadingWorklogs, setLoadingWorklogs] = useState(false);
  const [worklogTimeInput, setWorklogTimeInput] = useState("");
  const [worklogDesc, setWorklogDesc] = useState("");
  const [submittingWorklog, setSubmittingWorklog] = useState(false);

  // Subtasks
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [addingSubtask, setAddingSubtask] = useState(false);

  // Links
  const [newLinkType, setNewLinkType] = useState("blocks");
  const [newLinkTarget, setNewLinkTarget] = useState("");
  const [addingLink, setAddingLink] = useState(false);

  // Comments & Activity tabs
  const [feedTab, setFeedTab] = useState("comments");
  const [comments, setComments] = useState([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editingCommentBody, setEditingCommentBody] = useState("");
  const [mentionQuery, setMentionQuery] = useState(null);

  const [activity, setActivity] = useState([]);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const allowIssueEdit = canCreateOrEditIssues(role);
  const allowSubtaskCrud = canManageSubtaskStructure(role);
  const allowDeleteIssue = canDeleteIssue(role);

  const workflowColumns = useMemo(() => {
    const cols = project?.workflowColumns;
    if (Array.isArray(cols) && cols.length > 0) {
      return [...cols].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    return DEFAULT_WORKFLOW_COLUMNS;
  }, [project]);

  const epics = useMemo(
    () => allTasks.filter((t) => t.issueType === "epic" && t._id !== taskId),
    [allTasks, taskId]
  );

  const epicChildren = useMemo(() => {
    if (task?.issueType !== "epic") return [];
    return allTasks.filter((t) => {
      const eId = typeof t.epic === "object" ? t.epic?._id : t.epic;
      return eId === task._id;
    });
  }, [allTasks, task]);

  const linkCandidates = useMemo(
    () => allTasks.filter((t) => t._id !== taskId),
    [allTasks, taskId]
  );

  const loadComments = useCallback(async () => {
    if (typeof api.getComments !== "function") return;
    setLoadingComments(true);
    try {
      const res = await api.getComments(projectId, taskId, {
        page: 1,
        limit: 50,
      });
      const list = Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.data?.comments)
          ? res.data.comments
          : [];
      setComments(list);
    } catch {
      // non-fatal if comments endpoint unavailable in partial mocks
    } finally {
      setLoadingComments(false);
    }
  }, [api, projectId, taskId]);

  const loadActivity = useCallback(async () => {
    if (typeof api.getTaskActivity !== "function") return;
    setLoadingActivity(true);
    try {
      const res = await api.getTaskActivity(projectId, taskId, {
        page: 1,
        limit: 50,
      });
      const list = Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.data?.activity)
          ? res.data.activity
          : [];
      setActivity(list);
    } catch {
      // non-fatal
    } finally {
      setLoadingActivity(false);
    }
  }, [api, projectId, taskId]);

  const loadWorklogs = useCallback(async () => {
    if (typeof api.getWorklogs !== "function") return;
    setLoadingWorklogs(true);
    try {
      const res = await api.getWorklogs(projectId, taskId);
      const list = Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.data?.worklogs)
          ? res.data.worklogs
          : [];
      setWorklogs(list);
    } catch {
      // non-fatal
    } finally {
      setLoadingWorklogs(false);
    }
  }, [api, projectId, taskId]);

  const loadTask = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getTaskById(projectId, taskId);
      const t = res.data;
      setTask(t);
      setTitle(t.title || "");
      setDescription(t.description || "");
      setStatus(t.status || "todo");
      setIssueType(t.issueType || "task");
      setPriority(t.priority || "medium");
      setAssignedTo(t.assignedTo?._id || "");
      setEpicId(typeof t.epic === "object" ? t.epic?._id || "" : t.epic || "");
      setStoryPoints(
        t.storyPoints !== null && t.storyPoints !== undefined
          ? String(t.storyPoints)
          : ""
      );
      setLabels(Array.isArray(t.labels) ? t.labels : []);
      setStartDate(toDateInputValue(t.startDate));
      setDueDate(toDateInputValue(t.dueDate));
      setSprintId(typeof t.sprint === "object" ? t.sprint?._id || "" : t.sprint || "");
      setSelectedComponents(
        Array.isArray(t.components)
          ? t.components.map((c) => (typeof c === "object" ? c._id : c))
          : []
      );
      setSelectedFixVersions(
        Array.isArray(t.fixVersions)
          ? t.fixVersions.map((v) => (typeof v === "object" ? v._id : v))
          : []
      );
    } catch (err) {
      notify(err.message, "error");
      onClose();
    } finally {
      setLoading(false);
    }
  }, [api, projectId, taskId, notify, onClose]);

  useEffect(() => {
    loadTask();
    loadComments();
  }, [loadTask, loadComments]);

  useEffect(() => {
    if (feedTab === "activity") {
      loadActivity();
    } else if (feedTab === "worklogs") {
      loadWorklogs();
    }
  }, [feedTab, loadActivity, loadWorklogs]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSaveTask = async () => {
    setSavingTask(true);
    try {
      const formData = new FormData();
      formData.append("title", title.trim());
      formData.append("description", description.trim());
      formData.append("status", status);
      formData.append("issueType", issueType);
      formData.append("priority", priority);
      formData.append("assignedTo", assignedTo);
      if (issueType !== "epic") {
        formData.append("epic", epicId);
      }
      formData.append("storyPoints", storyPoints);
      formData.append("labels", JSON.stringify(labels));
      formData.append("startDate", startDate);
      formData.append("dueDate", dueDate);
      if (sprints.length > 0 || sprintId) {
        formData.append("sprint", sprintId);
      }
      if (components.length > 0 || selectedComponents.length > 0) {
        formData.append("components", JSON.stringify(selectedComponents));
      }
      if (versions.length > 0 || selectedFixVersions.length > 0) {
        formData.append("fixVersions", JSON.stringify(selectedFixVersions));
      }

      await api.updateTask(projectId, taskId, formData);
      notify("Task updated", "success");
      await loadTask();
      if (feedTab === "activity") loadActivity();
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSavingTask(false);
    }
  };

  const handleUploadAttachments = async (extraFiles = []) => {
    if (!extraFiles.length) return;
    setSavingTask(true);
    try {
      const formData = new FormData();
      for (const f of extraFiles) {
        formData.append("attachments", f);
      }
      const res = await api.updateTask(projectId, taskId, formData);
      const updatedAttachments = res?.data?.attachments;
      if (Array.isArray(updatedAttachments)) {
        setTask((prev) =>
          prev ? { ...prev, attachments: updatedAttachments } : prev
        );
      }
      notify("Attachments uploaded", "success");
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSavingTask(false);
    }
  };

  const handleDeleteAttachment = async (file) => {
    if (typeof api.deleteTaskAttachment !== "function") return;
    const filename = getRawFilenameFromUrl(file?.url);
    if (!filename) return;
    try {
      await api.deleteTaskAttachment(projectId, taskId, filename);
      setTask((prev) =>
        prev
          ? {
              ...prev,
              attachments: (prev.attachments || []).filter(
                (a) => a.url !== file.url
              ),
            }
          : prev
      );
      notify("Attachment removed");
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleDeleteTask = async () => {
    if (!window.confirm("Delete this task and all of its subtasks?")) return;
    try {
      await api.deleteTask(projectId, taskId);
      notify("Task deleted");
      onChanged();
      onClose();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleCloneIssue = async () => {
    if (!task) return;
    try {
      const fd = new FormData();
      fd.append("title", `Copy of ${task.title}`);
      if (task.description) fd.append("description", task.description);
      fd.append("issueType", task.issueType || "task");
      fd.append("priority", task.priority || "medium");
      fd.append("status", workflowColumns[0]?.id || "todo");
      if (task.storyPoints !== null && task.storyPoints !== undefined) {
        fd.append("storyPoints", String(task.storyPoints));
      }
      await api.createTask(projectId, fd);
      notify("Issue cloned", "success");
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const isWatching = useMemo(() => {
    if (!currentUser?._id || !task?.watchers) return false;
    return task.watchers.some((w) => (w._id || w) === currentUser._id);
  }, [task, currentUser]);

  const handleToggleWatch = async () => {
    if (typeof api.watchTask !== "function") return;
    try {
      const res = isWatching
        ? await api.unwatchTask(projectId, taskId)
        : await api.watchTask(projectId, taskId);
      const nextWatchers = res?.data?.watchers;
      if (Array.isArray(nextWatchers)) {
        setTask((prev) => (prev ? { ...prev, watchers: nextWatchers } : prev));
      } else {
        await loadTask();
      }
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleCopyLink = async () => {
    const keyOrId = task?.issueKey || taskId;
    const url = `${window.location.origin}/projects/${projectId}/issues/${keyOrId}`;
    try {
      await navigator.clipboard?.writeText(url);
      notify("Issue link copied", "success");
    } catch {
      notify(url, "info");
    }
  };

  const handleAddSubtask = async (e) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim()) return;
    setAddingSubtask(true);
    try {
      const res = await api.createSubTask(projectId, taskId, {
        title: newSubtaskTitle.trim(),
      });
      setNewSubtaskTitle("");
      if (res?.data) {
        setTask((prev) =>
          prev
            ? { ...prev, subtasks: [...(prev.subtasks || []), res.data] }
            : prev
        );
      }
      notify("Subtask added", "success");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setAddingSubtask(false);
    }
  };

  const handleToggleSubtask = async (subtask) => {
    const nextCompleted = !subtask.isCompleted;
    try {
      const res = await api.updateSubTask(projectId, subtask._id, {
        isCompleted: nextCompleted,
      });
      const updated = res?.data;
      setTask((prev) =>
        prev
          ? {
              ...prev,
              subtasks: (prev.subtasks || []).map((st) =>
                st._id === subtask._id
                  ? { ...st, ...(updated || {}), isCompleted: nextCompleted }
                  : st
              ),
            }
          : prev
      );
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleDeleteSubtask = async (subtaskId) => {
    try {
      await api.deleteSubTask(projectId, subtaskId);
      setTask((prev) =>
        prev
          ? {
              ...prev,
              subtasks: (prev.subtasks || []).filter(
                (st) => st._id !== subtaskId
              ),
            }
          : prev
      );
      notify("Subtask removed");
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleAddLink = async (e) => {
    e.preventDefault();
    if (!newLinkTarget || typeof api.addIssueLink !== "function") return;
    setAddingLink(true);
    try {
      await api.addIssueLink(projectId, taskId, {
        targetTaskId: newLinkTarget,
        linkType: newLinkType,
      });
      setNewLinkTarget("");
      await loadTask();
      notify("Issue link added", "success");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setAddingLink(false);
    }
  };

  const handleDeleteLink = async (linkId) => {
    if (typeof api.deleteIssueLink !== "function") return;
    try {
      await api.deleteIssueLink(projectId, taskId, linkId);
      await loadTask();
      notify("Link removed");
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleCommentChange = (val) => {
    setCommentBody(val);
    const match = val.match(/(?:^|\s)@([a-zA-Z0-9_.-]*)$/);
    setMentionQuery(match ? match[1].toLowerCase() : null);
  };

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    return members
      .filter((m) => {
        const uname = m.user?.username?.toLowerCase() || "";
        const fname = m.user?.fullName?.toLowerCase() || "";
        return uname.includes(mentionQuery) || fname.includes(mentionQuery);
      })
      .slice(0, 5);
  }, [mentionQuery, members]);

  const insertMention = (username) => {
    setCommentBody((prev) =>
      prev.replace(/@([a-zA-Z0-9_.-]*)$/, `@${username} `)
    );
    setMentionQuery(null);
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentBody.trim() || typeof api.createComment !== "function") return;
    setSubmittingComment(true);
    try {
      const res = await api.createComment(projectId, taskId, {
        body: commentBody.trim(),
      });
      if (res?.data) {
        setComments((prev) => [res.data, ...prev]);
      } else {
        await loadComments();
      }
      setCommentBody("");
      setMentionQuery(null);
      notify("Comment posted", "success");
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSaveCommentEdit = async (commentId) => {
    if (!editingCommentBody.trim() || typeof api.updateComment !== "function") {
      return;
    }
    try {
      const res = await api.updateComment(projectId, taskId, commentId, {
        body: editingCommentBody.trim(),
      });
      setComments((prev) =>
        prev.map((c) =>
          c._id === commentId
            ? { ...c, ...(res?.data || {}), body: editingCommentBody.trim() }
            : c
        )
      );
      setEditingCommentId(null);
      setEditingCommentBody("");
      notify("Comment updated", "success");
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleDeleteComment = async (commentId) => {
    if (typeof api.deleteComment !== "function") return;
    try {
      await api.deleteComment(projectId, taskId, commentId);
      setComments((prev) => prev.filter((c) => c._id !== commentId));
      notify("Comment deleted");
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleAddWorklog = async (e) => {
    e.preventDefault();
    if (typeof api.createWorklog !== "function") return;
    const mins = parseDurationToMinutes(worklogTimeInput);
    if (!mins) {
      notify("Enter a valid duration like 2h 30m, 1d, or 45m", "error");
      return;
    }
    setSubmittingWorklog(true);
    try {
      const res = await api.createWorklog(projectId, taskId, {
        timeSpentMinutes: mins,
        description: worklogDesc.trim(),
      });
      if (res?.data) {
        setWorklogs((prev) => [res.data, ...prev]);
      } else {
        await loadWorklogs();
      }
      setTask((prev) =>
        prev
          ? { ...prev, timeSpentMinutes: (prev.timeSpentMinutes || 0) + mins }
          : prev
      );
      setWorklogTimeInput("");
      setWorklogDesc("");
      notify("Work logged", "success");
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSubmittingWorklog(false);
    }
  };

  const handleDeleteWorklog = async (wl) => {
    if (typeof api.deleteWorklog !== "function") return;
    try {
      await api.deleteWorklog(projectId, taskId, wl._id);
      setWorklogs((prev) => prev.filter((item) => item._id !== wl._id));
      setTask((prev) =>
        prev
          ? {
              ...prev,
              timeSpentMinutes: Math.max(
                0,
                (prev.timeSpentMinutes || 0) - (wl.timeSpentMinutes || 0)
              ),
            }
          : prev
      );
      notify("Worklog removed");
      onChanged();
    } catch (err) {
      notify(err.message, "error");
    }
  };

  const handleAddLabel = (e) => {
    if (e.key === "Enter" || e.type === "click") {
      e.preventDefault();
      const val = labelInput.trim();
      if (val && !labels.includes(val)) {
        setLabels((prev) => [...prev, val]);
      }
      setLabelInput("");
    }
  };

  const SAFE_INLINE_IMAGE_MIME_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
  ]);

  const triggerDownload = (href, filename) => {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename || "attachment";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleOpenAttachment = async (file) => {
    const url = file?.url || "";
    if (!url) return;

    const declaredMime = String(file?.mimetype || "").toLowerCase();
    const fileName = getFileNameFromUrl(url);

    if (url.startsWith("blob:")) {
      if (SAFE_INLINE_IMAGE_MIME_TYPES.has(declaredMime)) {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        triggerDownload(url, fileName);
      }
      return;
    }

    if (
      url.startsWith("#") ||
      (isDemo && !url.startsWith("/api/") && !url.startsWith("http"))
    ) {
      notify(
        `Demo preview: ${fileName} (no file uploaded in offline demo)`,
        "info"
      );
      return;
    }

    setOpeningUrl(url);
    try {
      const blob = await fetchAttachmentBlob(url);
      const blobMime = String(blob.type || declaredMime).toLowerCase();
      const isSafeInlineImage =
        SAFE_INLINE_IMAGE_MIME_TYPES.has(blobMime) &&
        (!declaredMime || SAFE_INLINE_IMAGE_MIME_TYPES.has(declaredMime));
      const objectUrl = URL.createObjectURL(blob);
      if (isSafeInlineImage) {
        const popup = window.open(objectUrl, "_blank", "noopener,noreferrer");
        if (!popup) {
          triggerDownload(objectUrl, fileName);
        }
      } else {
        triggerDownload(objectUrl, fileName);
      }
      setTimeout(() => {
        URL.revokeObjectURL?.(objectUrl);
      }, 60_000);
    } catch (err) {
      notify(err.message || "Unable to open attachment", "error");
    } finally {
      setOpeningUrl((prev) => (prev === url ? "" : prev));
    }
  };

  const subtasks = task?.subtasks || [];
  const completedCount = subtasks.filter((s) => s.isCompleted).length;
  const issueLinks = task?.links || task?.issueLinks || [];
  const linkLabelMap = Object.fromEntries(LINK_TYPES.map((l) => [l.key, l.label]));

  return (
    <div
      className="drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer-panel drawer-panel-wide" role="dialog" aria-modal="true">
        <div className="drawer-header">
          <div className="drawer-breadcrumbs">
            {task && <IssueTypeIcon type={task.issueType || "task"} size={16} />}
            <span className="crumb-item">{project?.key || "PROJ"}</span>
            {task?.epic && typeof task.epic === "object" && (
              <>
                <span className="crumb-sep">/</span>
                <button
                  type="button"
                  className="crumb-link"
                  onClick={() => onSelectTask?.(task.epic._id)}
                >
                  {task.epic.issueKey || task.epic.title}
                </button>
              </>
            )}
            <span className="crumb-sep">/</span>
            <span className="task-key">
              {task?.issueKey || (task ? `TASK-${task._id.slice(-4)}` : "...")}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {task && (
              <>
                <button
                  type="button"
                  className={`btn btn-secondary btn-sm ${isWatching ? "active-watch" : ""}`}
                  onClick={handleToggleWatch}
                  title={isWatching ? "Stop watching" : "Watch issue"}
                >
                  👁 {task.watchers?.length || 0}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyLink}
                  title="Copy issue link"
                >
                  Copy link
                </button>
                {allowIssueEdit && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleCloneIssue}
                    title="Clone issue"
                  >
                    Clone
                  </button>
                )}
              </>
            )}
            {allowDeleteIssue && (
              <button
                type="button"
                className="btn-icon"
                onClick={handleDeleteTask}
                title="Delete task"
                style={{ color: "var(--danger)" }}
              >
                <TrashIcon />
              </button>
            )}
            <button
              type="button"
              className="btn-icon"
              onClick={onClose}
              aria-label="Close drawer"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {loading || !task ? (
            <div style={{ color: "var(--ink-muted)", padding: 20 }}>
              Loading task details...
            </div>
          ) : (
            <div className="jira-detail-grid">
              {/* Left Main Pane */}
              <div className="jira-detail-main">
                {allowIssueEdit ? (
                  <>
                    <div className="field">
                      <label className="field-label" htmlFor="edit-task-title">
                        Title
                      </label>
                      <input
                        id="edit-task-title"
                        className="input jira-title-input"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </div>

                    <div className="field">
                      <div className="desc-header-row">
                        <label className="field-label" htmlFor="edit-task-desc">
                          Description
                        </label>
                        <div className="segmented" role="tablist" aria-label="Description mode">
                          <button
                            type="button"
                            role="tab"
                            aria-selected={descTab === "edit"}
                            className={`segmented-btn ${descTab === "edit" ? "active" : ""}`}
                            onClick={() => setDescTab("edit")}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            role="tab"
                            aria-selected={descTab === "preview"}
                            className={`segmented-btn ${descTab === "preview" ? "active" : ""}`}
                            onClick={() => setDescTab("preview")}
                          >
                            Preview
                          </button>
                        </div>
                      </div>
                      {descTab === "edit" ? (
                        <textarea
                          id="edit-task-desc"
                          className="textarea"
                          rows={5}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder="Supports Markdown (**bold**, `code`, lists, [links](https://...), @mentions)..."
                        />
                      ) : (
                        <div className="md-preview-box">
                          <MarkdownContent
                            content={description}
                            emptyText="Nothing to preview."
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleSaveTask}
                        disabled={savingTask}
                      >
                        {savingTask ? "Saving..." : "Save task changes"}
                      </button>
                    </div>
                  </>
                ) : (
                  <div>
                    <h2 style={{ margin: "0 0 8px", fontSize: 19 }}>
                      {task.title}
                    </h2>
                    <MarkdownContent
                      content={task.description}
                      emptyText="No description provided."
                    />
                  </div>
                )}

                {/* Epic Child Issues */}
                {task.issueType === "epic" && (
                  <section className="detail-section">
                    <div className="drawer-section-title">
                      Child Issues ({epicChildren.length})
                    </div>
                    {epicChildren.length === 0 ? (
                      <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                        No child issues linked to this Epic yet.
                      </div>
                    ) : (
                      <div className="linked-issues-list">
                        {epicChildren.map((child) => (
                          <div
                            key={child._id}
                            className="linked-issue-row clickable"
                            onClick={() => onSelectTask?.(child._id)}
                          >
                            <IssueTypeIcon
                              type={child.issueType || "task"}
                              size={14}
                            />
                            <span className="task-key">
                              {child.issueKey || child._id.slice(-4)}
                            </span>
                            <span className="linked-issue-title">
                              {child.title}
                            </span>
                            <span className={`status-pill ${child.status}`}>
                              {STATUS_LABELS[child.status] || child.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Subtasks */}
                <section className="detail-section">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 10,
                    }}
                  >
                    <div className="drawer-section-title" style={{ margin: 0 }}>
                      Subtasks
                    </div>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 12,
                        color: "var(--ink-muted)",
                      }}
                    >
                      {completedCount}/{subtasks.length} done
                    </span>
                  </div>

                  {subtasks.length === 0 ? (
                    <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                      No subtasks yet.
                    </div>
                  ) : (
                    <div className="subtask-list">
                      {subtasks.map((st) => (
                        <div key={st._id} className="subtask-item">
                          <input
                            type="checkbox"
                            checked={!!st.isCompleted}
                            onChange={() => handleToggleSubtask(st)}
                            aria-label={`Toggle ${st.title}`}
                          />
                          <span
                            className={`subtask-title ${
                              st.isCompleted ? "done" : ""
                            }`}
                          >
                            {st.title}
                          </span>
                          {allowSubtaskCrud && (
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() => handleDeleteSubtask(st._id)}
                              aria-label="Delete subtask"
                              style={{ color: "var(--ink-muted)" }}
                            >
                              <TrashIcon size={13} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {allowSubtaskCrud && (
                    <form
                      onSubmit={handleAddSubtask}
                      style={{ display: "flex", gap: 8, marginTop: 10 }}
                    >
                      <input
                        className="input"
                        placeholder="Add a subtask..."
                        value={newSubtaskTitle}
                        onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="btn btn-secondary btn-sm"
                        disabled={addingSubtask || !newSubtaskTitle.trim()}
                      >
                        <PlusIcon /> Add
                      </button>
                    </form>
                  )}
                </section>

                {/* Issue Links */}
                <section className="detail-section">
                  <div className="drawer-section-title">
                    Linked Issues ({issueLinks.length})
                  </div>
                  {issueLinks.length > 0 && (
                    <div className="linked-issues-list" style={{ marginBottom: 10 }}>
                      {issueLinks.map((lnk) => {
                        const target =
                          lnk.issue || lnk.target || lnk.targetTask || {};
                        return (
                          <div key={lnk._id} className="linked-issue-row">
                            <span className="link-relation-badge">
                              {linkLabelMap[lnk.linkType] || lnk.linkType}
                            </span>
                            <button
                              type="button"
                              className="crumb-link"
                              onClick={() =>
                                target._id && onSelectTask?.(target._id)
                              }
                            >
                              {target.issueKey || ""} {target.title || "Issue"}
                            </button>
                            {allowIssueEdit && (
                              <button
                                type="button"
                                className="btn-icon"
                                aria-label="Remove link"
                                onClick={() => handleDeleteLink(lnk._id)}
                                style={{ marginLeft: "auto" }}
                              >
                                <TrashIcon size={12} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {allowIssueEdit && linkCandidates.length > 0 && (
                    <form
                      onSubmit={handleAddLink}
                      style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
                    >
                      <select
                        className="select"
                        aria-label="Link type"
                        style={{ width: 150 }}
                        value={newLinkType}
                        onChange={(e) => setNewLinkType(e.target.value)}
                      >
                        <option value="blocks">blocks</option>
                        <option value="relates_to">relates to</option>
                        <option value="duplicates">duplicates</option>
                      </select>
                      <select
                        className="select"
                        aria-label="Target issue"
                        style={{ flex: 1, minWidth: 160 }}
                        value={newLinkTarget}
                        onChange={(e) => setNewLinkTarget(e.target.value)}
                      >
                        <option value="">Select issue to link...</option>
                        {linkCandidates.map((cand) => (
                          <option key={cand._id} value={cand._id}>
                            {cand.issueKey ? `${cand.issueKey} — ` : ""}
                            {cand.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="btn btn-secondary btn-sm"
                        disabled={addingLink || !newLinkTarget}
                      >
                        Link
                      </button>
                    </form>
                  )}
                </section>

                {/* Attachments */}
                <section className="detail-section">
                  <div className="drawer-section-title">
                    Attachments ({task.attachments?.length || 0})
                  </div>

                  {task.attachments?.length > 0 ? (
                    <div className="attachment-list">
                      {task.attachments.map((file, i) => (
                        <div key={`${file.url}-${i}`} className="attachment-item">
                          <button
                            type="button"
                            className="attachment-open-btn"
                            aria-label={`Open ${getFileNameFromUrl(file.url)}`}
                            onClick={() => handleOpenAttachment(file)}
                            disabled={openingUrl === file.url}
                          >
                            <div className="attachment-info">
                              <ExternalIcon />
                              <span className="attachment-name">
                                {getFileNameFromUrl(file.url)}
                              </span>
                            </div>
                            <span
                              style={{
                                fontFamily: "var(--font-mono)",
                                fontSize: 11.5,
                                color: "var(--ink-muted)",
                              }}
                            >
                              {openingUrl === file.url
                                ? "Opening..."
                                : formatFileSize(file.size)}
                            </span>
                          </button>
                          {allowIssueEdit && (
                            <button
                              type="button"
                              className="btn-icon"
                              aria-label="Delete attachment"
                              onClick={() => handleDeleteAttachment(file)}
                              style={{ color: "var(--ink-muted)" }}
                            >
                              <TrashIcon size={13} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                      No attachments on this task.
                    </div>
                  )}

                  {allowIssueEdit && (
                    <label
                      className="dropzone"
                      style={{ marginTop: 10, padding: 12 }}
                    >
                      <input
                        type="file"
                        multiple
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const picked = Array.from(e.target.files || []);
                          e.target.value = "";
                          handleUploadAttachments(picked);
                        }}
                      />
                      Upload additional attachments
                    </label>
                  )}
                </section>

                {/* Tabbed Comments / Activity History */}
                <section className="detail-section">
                  <div className="tabs-bar" role="tablist" style={{ marginBottom: 12 }}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={feedTab === "comments"}
                      className={`tab-btn ${feedTab === "comments" ? "active" : ""}`}
                      onClick={() => setFeedTab("comments")}
                    >
                      Comments <span className="tab-count">{comments.length}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={feedTab === "activity"}
                      className={`tab-btn ${feedTab === "activity" ? "active" : ""}`}
                      onClick={() => setFeedTab("activity")}
                    >
                      Activity
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={feedTab === "worklogs"}
                      className={`tab-btn ${feedTab === "worklogs" ? "active" : ""}`}
                      onClick={() => setFeedTab("worklogs")}
                    >
                      Worklogs
                    </button>
                  </div>

                  {feedTab === "comments" ? (
                    <div>
                      <form onSubmit={handleAddComment} style={{ position: "relative", marginBottom: 14 }}>
                        <textarea
                          className="textarea"
                          rows={2}
                          placeholder="Add a comment... Use @username to mention teammates"
                          value={commentBody}
                          onChange={(e) => handleCommentChange(e.target.value)}
                        />
                        {mentionSuggestions.length > 0 && (
                          <div className="mention-autocomplete" role="listbox">
                            {mentionSuggestions.map((m) => (
                              <button
                                key={m.user._id}
                                type="button"
                                className="mention-option"
                                onClick={() => insertMention(m.user.username)}
                              >
                                <span className="avatar avatar-sm">
                                  {getInitials(m.user.fullName || m.user.username)}
                                </span>
                                <span>
                                  <strong>{m.user.fullName || m.user.username}</strong>{" "}
                                  <span style={{ color: "var(--ink-muted)" }}>
                                    @{m.user.username}
                                  </span>
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={submittingComment || !commentBody.trim()}
                          >
                            {submittingComment ? "Posting..." : "Comment"}
                          </button>
                        </div>
                      </form>

                      {loadingComments ? (
                        <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                          Loading comments...
                        </div>
                      ) : comments.length === 0 ? (
                        <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                          No comments yet.
                        </div>
                      ) : (
                        <div className="comments-list">
                          {comments.map((c) => {
                            const isAuthor =
                              currentUser?._id &&
                              (c.author?._id || c.author) === currentUser._id;
                            const canDeleteComment =
                              isAuthor ||
                              role === UserRolesEnum.ADMIN ||
                              role === UserRolesEnum.PROJECT_ADMIN;

                            return (
                              <div key={c._id} className="comment-card">
                                <div className="comment-header">
                                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    <span className="avatar avatar-sm">
                                      {getInitials(
                                        c.author?.fullName || c.author?.username || "?"
                                      )}
                                    </span>
                                    <strong>
                                      {c.author?.fullName || c.author?.username || "User"}
                                    </strong>
                                    <span style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                                      {formatDate(c.createdAt)}
                                      {c.editedAt ? " (edited)" : ""}
                                    </span>
                                  </div>
                                  <div style={{ display: "flex", gap: 6 }}>
                                    {isAuthor && (
                                      <button
                                        type="button"
                                        className="btn-link-sm"
                                        onClick={() => {
                                          setEditingCommentId(c._id);
                                          setEditingCommentBody(c.body);
                                        }}
                                      >
                                        Edit
                                      </button>
                                    )}
                                    {canDeleteComment && (
                                      <button
                                        type="button"
                                        className="btn-link-sm danger"
                                        onClick={() => handleDeleteComment(c._id)}
                                      >
                                        Delete
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {editingCommentId === c._id ? (
                                  <div style={{ marginTop: 8 }}>
                                    <textarea
                                      className="textarea"
                                      rows={2}
                                      value={editingCommentBody}
                                      onChange={(e) =>
                                        setEditingCommentBody(e.target.value)
                                      }
                                    />
                                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                                      <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        onClick={() => handleSaveCommentEdit(c._id)}
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => setEditingCommentId(null)}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div style={{ marginTop: 6 }}>
                                    <MarkdownContent content={c.body} />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : feedTab === "activity" ? (
                    loadingActivity ? (
                      <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                        Loading activity...
                      </div>
                    ) : activity.length === 0 ? (
                      <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                        No activity recorded yet.
                      </div>
                    ) : (
                      <div className="activity-list">
                        {activity.map((ev) => (
                          <div key={ev._id} className="activity-item">
                            <div className="activity-meta">
                              <strong>
                                {ev.actor?.fullName || ev.actor?.username || "System"}
                              </strong>{" "}
                              <span>{ev.action}</span> ·{" "}
                              <span style={{ color: "var(--ink-muted)" }}>
                                {formatDate(ev.createdAt)}
                              </span>
                            </div>
                            {Array.isArray(ev.changes) && ev.changes.length > 0 && (
                              <ul className="activity-changes">
                                {ev.changes.map((ch, idx) => (
                                  <li key={idx}>
                                    <code>{ch.field}</code>:{" "}
                                    <span>{ch.fromDisplay ?? ch.from ?? "—"}</span>{" "}
                                    → <span>{ch.toDisplay ?? ch.to ?? "—"}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )
                  ) : (
                    <div>
                      <div className="worklog-summary-bar">
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                          <span>
                            Logged: <strong>{formatDurationMinutes(task.timeSpentMinutes || 0)}</strong>
                          </span>
                          <span>
                            Remaining:{" "}
                            <strong>
                              {task.remainingEstimateMinutes !== null &&
                              task.remainingEstimateMinutes !== undefined
                                ? formatDurationMinutes(task.remainingEstimateMinutes)
                                : "—"}
                            </strong>
                          </span>
                        </div>
                        <div className="progress-track">
                          <div
                            className="progress-fill"
                            style={{
                              width: `${
                                (task.timeSpentMinutes || 0) +
                                  (task.remainingEstimateMinutes || 0) >
                                0
                                  ? Math.min(
                                      100,
                                      Math.round(
                                        ((task.timeSpentMinutes || 0) /
                                          ((task.timeSpentMinutes || 0) +
                                            (task.remainingEstimateMinutes || 0))) *
                                          100
                                      )
                                    )
                                  : task.timeSpentMinutes > 0
                                    ? 100
                                    : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>

                      {allowIssueEdit && (
                        <form
                          onSubmit={handleAddWorklog}
                          style={{ display: "flex", gap: 8, marginTop: 12, marginBottom: 12, flexWrap: "wrap" }}
                        >
                          <input
                            className="input"
                            style={{ width: 130 }}
                            placeholder="e.g. 2h 30m"
                            aria-label="Time spent"
                            value={worklogTimeInput}
                            onChange={(e) => setWorklogTimeInput(e.target.value)}
                          />
                          <input
                            className="input"
                            style={{ flex: 1, minWidth: 150 }}
                            placeholder="Work description (optional)"
                            value={worklogDesc}
                            onChange={(e) => setWorklogDesc(e.target.value)}
                          />
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={submittingWorklog || !worklogTimeInput.trim()}
                          >
                            {submittingWorklog ? "Logging..." : "Log work"}
                          </button>
                        </form>
                      )}

                      {loadingWorklogs ? (
                        <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                          Loading worklogs...
                        </div>
                      ) : worklogs.length === 0 ? (
                        <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                          No work logged yet.
                        </div>
                      ) : (
                        <div className="comments-list">
                          {worklogs.map((wl) => {
                            const isWlAuthor =
                              currentUser?._id &&
                              (wl.author?._id || wl.author) === currentUser._id;
                            const canDelWl =
                              isWlAuthor ||
                              role === UserRolesEnum.ADMIN ||
                              role === UserRolesEnum.PROJECT_ADMIN;
                            return (
                              <div key={wl._id} className="comment-card">
                                <div className="comment-header">
                                  <div>
                                    <strong>
                                      {wl.author?.fullName ||
                                        wl.author?.username ||
                                        "User"}
                                    </strong>{" "}
                                    logged{" "}
                                    <strong>
                                      {formatDurationMinutes(wl.timeSpentMinutes)}
                                    </strong>{" "}
                                    ·{" "}
                                    <span style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                                      {formatDate(wl.startedAt || wl.createdAt)}
                                    </span>
                                  </div>
                                  {canDelWl && (
                                    <button
                                      type="button"
                                      className="btn-link-sm danger"
                                      onClick={() => handleDeleteWorklog(wl)}
                                    >
                                      Delete
                                    </button>
                                  )}
                                </div>
                                {wl.description && (
                                  <div style={{ fontSize: 13, marginTop: 4, color: "var(--ink-secondary)" }}>
                                    {wl.description}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </div>

              {/* Right Metadata Sidebar */}
              <div className="jira-detail-sidebar">
                <div className="field">
                  <label className="field-label" htmlFor="edit-task-status">
                    Status
                  </label>
                  <select
                    id="edit-task-status"
                    className="select"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    disabled={!allowIssueEdit}
                  >
                    {workflowColumns.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="edit-task-type">
                    Issue Type
                  </label>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <IssueTypeIcon type={issueType} size={16} />
                    <select
                      id="edit-task-type"
                      className="select"
                      value={issueType}
                      onChange={(e) => setIssueType(e.target.value)}
                      disabled={!allowIssueEdit}
                    >
                      {ISSUE_TYPES.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="edit-task-priority">
                    Priority
                  </label>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <PriorityIcon priority={priority} size={16} />
                    <select
                      id="edit-task-priority"
                      className="select"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                      disabled={!allowIssueEdit}
                    >
                      {ISSUE_PRIORITIES.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="edit-task-assignee">
                    Assignee
                  </label>
                  <select
                    id="edit-task-assignee"
                    className="select"
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    disabled={!allowIssueEdit}
                  >
                    <option value="">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.user._id} value={m.user._id}>
                        {m.user.fullName || m.user.username}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <span className="field-label">Reporter</span>
                  <div className="sidebar-readonly-val">
                    {task.reporter?.fullName ||
                      task.reporter?.username ||
                      task.assignedBy?.fullName ||
                      task.assignedBy?.username ||
                      "—"}
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="edit-task-epic">
                    Epic
                  </label>
                  <select
                    id="edit-task-epic"
                    className="select"
                    value={epicId}
                    onChange={(e) => setEpicId(e.target.value)}
                    disabled={!allowIssueEdit || issueType === "epic"}
                  >
                    <option value="">None</option>
                    {epics.map((ep) => (
                      <option key={ep._id} value={ep._id}>
                        {ep.issueKey ? `${ep.issueKey} — ` : ""}
                        {ep.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="edit-task-points">
                    Story Points
                  </label>
                  <input
                    id="edit-task-points"
                    type="number"
                    min="0"
                    max="1000"
                    step="0.5"
                    className="input"
                    value={storyPoints}
                    onChange={(e) => setStoryPoints(e.target.value)}
                    disabled={!allowIssueEdit}
                  />
                </div>

                {sprints.length > 0 && (
                  <div className="field">
                    <label className="field-label" htmlFor="edit-task-sprint">
                      Sprint
                    </label>
                    <select
                      id="edit-task-sprint"
                      className="select"
                      value={sprintId}
                      onChange={(e) => setSprintId(e.target.value)}
                      disabled={!allowIssueEdit}
                    >
                      <option value="">Backlog</option>
                      {sprints
                        .filter((sp) => sp.status !== "completed")
                        .map((sp) => (
                          <option key={sp._id} value={sp._id}>
                            {sp.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                {components.length > 0 && (
                  <div className="field">
                    <label className="field-label" htmlFor="edit-task-components">
                      Components
                    </label>
                    <select
                      id="edit-task-components"
                      className="select"
                      value={selectedComponents[0] || ""}
                      onChange={(e) =>
                        setSelectedComponents(e.target.value ? [e.target.value] : [])
                      }
                      disabled={!allowIssueEdit}
                    >
                      <option value="">None</option>
                      {components.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {versions.length > 0 && (
                  <div className="field">
                    <label className="field-label" htmlFor="edit-task-fix-version">
                      Fix Version
                    </label>
                    <select
                      id="edit-task-fix-version"
                      className="select"
                      value={selectedFixVersions[0] || ""}
                      onChange={(e) =>
                        setSelectedFixVersions(e.target.value ? [e.target.value] : [])
                      }
                      disabled={!allowIssueEdit}
                    >
                      <option value="">None</option>
                      {versions.map((v) => (
                        <option key={v._id} value={v._id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="field">
                  <span className="field-label">Labels</span>
                  <div className="labels-chip-list">
                    {labels.map((lbl) => (
                      <span key={lbl} className="label-chip">
                        {lbl}
                        {allowIssueEdit && (
                          <button
                            type="button"
                            className="chip-remove"
                            aria-label={`Remove label ${lbl}`}
                            onClick={() =>
                              setLabels((prev) => prev.filter((l) => l !== lbl))
                            }
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  {allowIssueEdit && (
                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      <input
                        className="input"
                        placeholder="Add label..."
                        value={labelInput}
                        onChange={(e) => setLabelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddLabel(e);
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label="Add label"
                        onClick={handleAddLabel}
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="edit-task-start-date">
                    Start Date
                  </label>
                  <input
                    id="edit-task-start-date"
                    type="date"
                    className="input"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    disabled={!allowIssueEdit}
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="edit-task-due-date">
                    Due Date
                  </label>
                  <input
                    id="edit-task-due-date"
                    type="date"
                    className="input"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    disabled={!allowIssueEdit}
                  />
                </div>

                <div className="sidebar-timestamps">
                  <div>Created: {formatDate(task.createdAt)}</div>
                  {task.resolvedAt && (
                    <div>Resolved: {formatDate(task.resolvedAt)}</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
