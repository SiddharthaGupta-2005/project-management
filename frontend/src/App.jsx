import React, { useEffect, useState } from "react";
import { useAuth } from "./context/AuthContext.jsx";
import { AuthPage } from "./pages/AuthPage.jsx";
import { WorkspacePage } from "./pages/WorkspacePage.jsx";
import { ToastStack } from "./components/Toast.jsx";
import { ErrorBoundary } from "./components/ErrorBoundary.jsx";

const VALID_ROUTE_TOKEN = /^[a-zA-Z0-9_-]{3,128}$/;
const VALID_ID_PARAM = /^[a-zA-Z0-9_-]{1,64}$/;

export function parseAppRoute(pathname = window.location.pathname) {
  const path = pathname || "/";
  if (path === "/" || path === "/index.html") {
    return { type: "home", mode: "login", token: "" };
  }

  if (path === "/your-work" || path === "/your-work/") {
    return { type: "workspace", section: "your_work", mode: "login", token: "" };
  }

  if (path === "/filters" || path === "/filters/") {
    return { type: "workspace", section: "filters", mode: "login", token: "" };
  }

  const issueMatch = path.match(/^\/projects\/([^/]+)\/issues\/([^/]+)\/?$/);
  if (
    issueMatch &&
    VALID_ID_PARAM.test(issueMatch[1]) &&
    VALID_ID_PARAM.test(issueMatch[2])
  ) {
    return {
      type: "workspace",
      section: "issue",
      projectId: issueMatch[1],
      issueKey: issueMatch[2],
      mode: "login",
      token: "",
    };
  }

  const projectMatch = path.match(/^\/projects\/([^/]+)\/?$/);
  if (projectMatch && VALID_ID_PARAM.test(projectMatch[1])) {
    return {
      type: "workspace",
      section: "project",
      projectId: projectMatch[1],
      mode: "login",
      token: "",
    };
  }

  const resetMatch = path.match(/^\/reset-password\/([^/]+)\/?$/);
  if (resetMatch && VALID_ROUTE_TOKEN.test(resetMatch[1])) {
    return { type: "auth", mode: "reset", token: resetMatch[1] };
  }

  const verifyMatch = path.match(/^\/verify-email\/([^/]+)\/?$/);
  if (verifyMatch && VALID_ROUTE_TOKEN.test(verifyMatch[1])) {
    return { type: "auth", mode: "verify", token: verifyMatch[1] };
  }

  return { type: "not_found", pathname: path };
}

export default function App() {
  const { user, loading } = useAuth();
  const [route, setRoute] = useState(() => parseAppRoute());

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseAppRoute());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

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

  const handleGoHome = () => {
    window.history.pushState({}, "", "/");
    setRoute(parseAppRoute("/"));
  };

  const handleClearRoute = () => {
    setRoute(parseAppRoute("/"));
  };

  return (
    <ErrorBoundary>
      {route.type === "not_found" ? (
        <main className="status-shell">
          <section className="status-card">
            <div className="brand-mark">
              <span className="brand-mark-badge">P</span>
              <span>Project Camp</span>
            </div>
            <h1>404 — Page not found</h1>
            <p className="status-card-desc">
              We couldn&apos;t find a page at{" "}
              <code>{route.pathname}</code>. Return to your workspace home to
              continue.
            </p>
            <div className="status-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleGoHome}
              >
                Go to home
              </button>
            </div>
          </section>
        </main>
      ) : user ? (
        <WorkspacePage initialRoute={route} />
      ) : (
        <AuthPage
          initialMode={route.mode}
          routeToken={route.token}
          onClearRoute={handleClearRoute}
        />
      )}
      <ToastStack />
    </ErrorBoundary>
  );
}
