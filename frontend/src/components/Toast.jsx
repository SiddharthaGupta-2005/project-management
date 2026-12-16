import React from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { CloseIcon } from "./Icons.jsx";

export function ToastStack() {
  const { toasts, dismissToast } = useAuth();
  if (!toasts.length) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.type || ""}`}>
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            style={{
              background: "none",
              border: "none",
              color: "inherit",
              opacity: 0.8,
              padding: 0,
              display: "inline-flex",
            }}
            aria-label="Dismiss"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
