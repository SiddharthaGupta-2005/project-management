import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App, { parseAppRoute } from "../src/App.jsx";
import { AuthProvider } from "../src/context/AuthContext.jsx";

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("App root routing and auth gate", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("shows loading indicator while auth state is resolving", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    expect(screen.getByText("Loading Project Camp...")).toBeInTheDocument();
  });

  it("renders login mode on / when unauthenticated", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    expect(
      await screen.findByRole("heading", { name: "Sign in" })
    ).toBeInTheDocument();
  });

  it("renders reset password mode for /reset-password/:token route", async () => {
    window.history.replaceState({}, "", "/reset-password/reset-abc-123");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    expect(
      await screen.findByRole("heading", { name: "Choose a new password" })
    ).toBeInTheDocument();
  });

  it("renders verify email mode for /verify-email/:token route", async () => {
    window.history.replaceState({}, "", "/verify-email/verify-xyz-999");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        if (url.includes("/auth/verify-email/verify-xyz-999")) {
          return jsonResponse(200, { data: { isEmailVerified: true } });
        }
        return jsonResponse(401, { message: "Unauthorized" });
      })
    );

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    expect(
      await screen.findByText("Your email is verified. You can sign in now.")
    ).toBeInTheDocument();
  });

  it("renders 404 fallback for unknown paths and navigates back home", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/nonexistent/page");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    expect(
      await screen.findByRole("heading", { name: "404 — Page not found" })
    ).toBeInTheDocument();
    expect(screen.getByText("/nonexistent/page")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go to home" }));

    expect(window.location.pathname).toBe("/");
    expect(
      await screen.findByRole("heading", { name: "Sign in" })
    ).toBeInTheDocument();
  });

  it("reacts to browser popstate navigation events", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    expect(
      await screen.findByRole("heading", { name: "Sign in" })
    ).toBeInTheDocument();

    act(() => {
      window.history.pushState({}, "", "/missing-route");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(
      await screen.findByRole("heading", { name: "404 — Page not found" })
    ).toBeInTheDocument();
  });

  it("renders WorkspacePage when user is authenticated", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        if (url.includes("/auth/current-user")) {
          return jsonResponse(200, {
            data: {
              _id: "u1",
              username: "ananya",
              email: "ananya@test.com",
            },
          });
        }
        if (url.includes("/projects/")) {
          return jsonResponse(200, { data: [] });
        }
        if (url.includes("/healthcheck/")) {
          return jsonResponse(200, { data: { status: "OK" } });
        }
        return jsonResponse(404, { message: "Not found" });
      })
    );

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByText("Welcome to Project Camp")).toBeInTheDocument()
    );
  });

  it("clears in-memory verify route state so signing out does not re-trigger /auth/verify-email", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/verify-email/verify-once-tok");

    const fetchMock = vi.fn(async (url) => {
      if (url.includes("/auth/verify-email/verify-once-tok")) {
        return jsonResponse(200, { data: { isEmailVerified: true } });
      }
      if (url.includes("/auth/login")) {
        return jsonResponse(200, {
          data: {
            user: {
              _id: "u1",
              username: "ananya",
              email: "ananya@test.com",
            },
          },
        });
      }
      if (url.includes("/auth/logout")) {
        return jsonResponse(200, { data: {} });
      }
      if (url.includes("/projects/")) {
        return jsonResponse(200, { data: [] });
      }
      if (url.includes("/healthcheck/")) {
        return jsonResponse(200, { data: { status: "OK" } });
      }
      return jsonResponse(401, { message: "Unauthorized" });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    expect(
      await screen.findByText("Your email is verified. You can sign in now.")
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");

    await user.click(screen.getByRole("button", { name: "Continue to sign in" }));
    await user.type(screen.getByLabelText("Email or username"), "ananya");
    await user.type(screen.getByLabelText("Password"), "Password123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("Welcome to Project Camp")
    ).toBeInTheDocument();

    await user.click(screen.getByLabelText("Sign out"));
    expect(
      await screen.findByRole("heading", { name: "Sign in" })
    ).toBeInTheDocument();

    const verifyCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/auth/verify-email/")
    );
    expect(verifyCalls).toHaveLength(1);
  });

  it("parses deep-link routes for /your-work, /filters, /projects/:id, and /projects/:id/issues/:key", () => {
    expect(parseAppRoute("/your-work")).toMatchObject({
      type: "workspace",
      section: "your_work",
    });
    expect(parseAppRoute("/filters")).toMatchObject({
      type: "workspace",
      section: "filters",
    });
    expect(parseAppRoute("/projects/p_1")).toMatchObject({
      type: "workspace",
      section: "project",
      projectId: "p_1",
    });
    expect(parseAppRoute("/projects/p_1/issues/CORE-12")).toMatchObject({
      type: "workspace",
      section: "issue",
      projectId: "p_1",
      issueKey: "CORE-12",
    });
    expect(parseAppRoute("/projects/../etc/passwd")).toMatchObject({
      type: "not_found",
    });
  });
});
