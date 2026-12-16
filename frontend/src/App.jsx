import React from "react";
import { useAuth } from "./context/AuthContext.jsx";
import { AuthPage } from "./pages/AuthPage.jsx";
import { WorkspacePage } from "./pages/WorkspacePage.jsx";
import { ToastStack } from "./components/Toast.jsx";

function parseAuthRoute() {
  const path = window.location.pathname;
  const resetMatch = path.match(/^\/reset-password\/([^/]+)/);
  if (resetMatch) return { mode: "reset", token: resetMatch[1] };

  const verifyMatch = path.match(/^\/verify-email\/([^/]+)/);
  if (verifyMatch) return { mode: "verify", token: verifyMatch[1] };

  return { mode: "login", token: "" };
}

export default function App() {
  const { user, loading } = useAuth();
  const route = parseAuthRoute();

  if (loading) {
    return (
      <div
        style={{
          height: "100vh",
          display: "grid",
          placeItems: "center",
          color: "var(--ink-muted)",
          fontSize: 13.5,
        }}
      >
        Loading Project Camp...
      </div>
    );
  }

  return (
    <>
      {user ? (
        <WorkspacePage />
      ) : (
        <AuthPage initialMode={route.mode} routeToken={route.token} />
      )}
      <ToastStack />
    </>
  );
}
