import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { formatDate } from "../utils/format.js";

export function NotificationsPopover({ onNavigateNotification }) {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useRef(null);

  const loadNotifications = useCallback(async () => {
    if (typeof api.getNotifications !== "function") return;
    try {
      const res = await api.getNotifications({ page: 1, limit: 20 });
      const payload = res?.data || {};
      const list = Array.isArray(payload)
        ? payload
        : Array.isArray(payload.notifications)
          ? payload.notifications
          : [];
      setNotifications(list);
      setUnreadCount(
        typeof payload.unreadCount === "number"
          ? payload.unreadCount
          : list.filter((n) => !n.isRead).length
      );
    } catch {
      // silent polling failure
    }
  }, [api]);

  useEffect(() => {
    loadNotifications();
    const interval = setInterval(loadNotifications, 30_000);
    const onFocus = () => loadNotifications();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadNotifications]);

  useEffect(() => {
    const onDocClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handleMarkAllRead = async () => {
    if (typeof api.markAllNotificationsRead !== "function") return;
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const handleItemClick = async (n) => {
    if (!n.isRead && typeof api.markNotificationRead === "function") {
      try {
        await api.markNotificationRead(n._id);
        setNotifications((prev) =>
          prev.map((item) =>
            item._id === n._id ? { ...item, isRead: true } : item
          )
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // ignore
      }
    }
    setOpen(false);
    onNavigateNotification?.(n);
  };

  return (
    <div ref={containerRef} className="notifications-wrap">
      <button
        type="button"
        className="btn btn-secondary btn-sm notifications-bell-btn"
        aria-label="Notifications"
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) loadNotifications();
        }}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="notif-badge" data-testid="notif-unread-badge">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="notifications-popover" role="dialog" aria-label="Notifications inbox">
          <div className="notifications-popover-header">
            <strong>Notifications</strong>
            {unreadCount > 0 && (
              <button
                type="button"
                className="btn-link-sm"
                onClick={handleMarkAllRead}
              >
                Mark all as read
              </button>
            )}
          </div>

          <div className="notifications-list">
            {notifications.length === 0 ? (
              <div className="notifications-empty">You&apos;re all caught up.</div>
            ) : (
              notifications.map((n) => (
                <button
                  key={n._id}
                  type="button"
                  className={`notification-item ${n.isRead ? "read" : "unread"}`}
                  onClick={() => handleItemClick(n)}
                >
                  <div className="notification-title">
                    {!n.isRead && <span className="notif-unread-dot" />}
                    <span>{n.title}</span>
                  </div>
                  {n.body && <div className="notification-body">{n.body}</div>}
                  <div className="notification-time">
                    {formatDate(n.createdAt)}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
