import React from "react";
import { ISSUE_PRIORITY_LABELS, ISSUE_TYPE_LABELS } from "../utils/constants.js";

export function IssueTypeIcon({ type = "task", size = 16 }) {
  const label = ISSUE_TYPE_LABELS[type] || "Task";

  if (type === "epic") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={label}
        role="img"
        className="jira-type-icon jira-type-epic"
      >
        <rect width="16" height="16" rx="3" fill="#6554C0" />
        <path
          d="M9.2 3 4.8 8.7h3l-.8 4.3 4.2-5.7h-3L9.2 3Z"
          fill="#fff"
        />
      </svg>
    );
  }

  if (type === "story") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={label}
        role="img"
        className="jira-type-icon jira-type-story"
      >
        <rect width="16" height="16" rx="3" fill="#36B37E" />
        <path
          d="M5 3.5h6a.5.5 0 0 1 .5.5v8.5L8 10.2 4.5 12.5V4a.5.5 0 0 1 .5-.5Z"
          fill="#fff"
        />
      </svg>
    );
  }

  if (type === "bug") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={label}
        role="img"
        className="jira-type-icon jira-type-bug"
      >
        <rect width="16" height="16" rx="3" fill="#FF5630" />
        <circle cx="8" cy="8" r="3.2" fill="#fff" />
      </svg>
    );
  }

  if (type === "subtask") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={label}
        role="img"
        className="jira-type-icon jira-type-subtask"
      >
        <rect width="16" height="16" rx="3" fill="#00B8D9" />
        <rect x="4" y="4" width="4.5" height="4.5" rx="1" fill="#fff" />
        <rect x="7.5" y="7.5" width="4.5" height="4.5" rx="1" fill="#fff" opacity="0.85" />
      </svg>
    );
  }

  // Default: task
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-label={label}
      role="img"
      className="jira-type-icon jira-type-task"
    >
      <rect width="16" height="16" rx="3" fill="#2684FF" />
      <path
        d="M4.5 8.2 6.8 10.5 11.5 5.5"
        fill="none"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PriorityIcon({ priority = "medium", size = 14 }) {
  const label = ISSUE_PRIORITY_LABELS[priority] || "Medium";

  if (priority === "highest") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={`Priority: ${label}`}
        role="img"
        className="jira-priority-icon"
      >
        <path
          d="M3.5 8.2 8 3.7l4.5 4.5M3.5 12.2 8 7.7l4.5 4.5"
          fill="none"
          stroke="#CD1317"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (priority === "high") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={`Priority: ${label}`}
        role="img"
        className="jira-priority-icon"
      >
        <path
          d="M3.5 10 8 5.5 12.5 10"
          fill="none"
          stroke="#E97F33"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (priority === "low") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={`Priority: ${label}`}
        role="img"
        className="jira-priority-icon"
      >
        <path
          d="M3.5 6 8 10.5 12.5 6"
          fill="none"
          stroke="#2A8735"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (priority === "lowest") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        aria-label={`Priority: ${label}`}
        role="img"
        className="jira-priority-icon"
      >
        <path
          d="M3.5 4 8 8.5 12.5 4M3.5 8 8 12.5 12.5 8"
          fill="none"
          stroke="#57A55A"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Default: medium
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-label={`Priority: ${label}`}
      role="img"
      className="jira-priority-icon"
    >
      <path
        d="M3.5 6.2h9M3.5 9.8h9"
        fill="none"
        stroke="#E9A800"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}
