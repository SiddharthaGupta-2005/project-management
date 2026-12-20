import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../../src/context/AuthContext.jsx";
import { ToastStack } from "../../src/components/Toast.jsx";
import { getStoredTokens, setStoredTokens } from "../../src/api/client.js";
import * as demoData from "../../src/api/demoData.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function Harness() {
  const {
    user,
    isDemo,
    loading,
    login,
    register,
    logout,
    enterDemoMode,
    notify,
  } = useAuth();

  return (
    <div>
      <div data-testid="loading">{String(loading)}</div>
      <div data-testid="demo">{String(isDemo)}</div>
      <div data-testid="user">{user ? user.username : "none"}</div>
      <button
        type="button"
        onClick={() => login({ email: "a@test.com", password: "secret" })}
      >
        Login
      </button>
      <button
        type="button"
        onClick={() =>
          register({
            email: "a@test.com",
            username: "ananya",
            password: "secret",
          })
        }
      >
        Register
      </button>
      <button type="button" onClick={logout}>
        Logout
      </button>
      <button type="button" onClick={enterDemoMode}>
        Demo
      </button>
      <button type="button" onClick={() => notify("Saved note", "success")}>
        Toast
      </button>
      <ToastStack />
    </div>
  );
}

describe("AuthContext", () => {
  it("hydrates current user on mount when session is valid", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(200, { data: { _id: "u1", username: "ananya" } })
      )
    );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false")
    );
    expect(screen.getByTestId("user")).toHaveTextContent("ananya");
    expect(screen.getByTestId("demo")).toHaveTextContent("false");
  });

  it("clears user and stops loading when initial current-user check fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false")
    );
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("logs in, stores tokens, registers, and logs out even when server logout fails", async () => {
    vi.stubEnv("VITE_AUTH_MODE", "hybrid");
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url) => {
      if (url.includes("/auth/current-user") || url.includes("/auth/refresh-token")) {
        return jsonResponse(401, { message: "Unauthorized" });
      }
      if (url.includes("/auth/login")) {
        return jsonResponse(200, {
          data: {
            user: { _id: "u1", username: "kabir" },
            accessToken: "acc-live",
            refreshToken: "ref-live",
          },
        });
      }
      if (url.includes("/auth/register")) {
        return jsonResponse(201, { data: {} });
      }
      if (url.includes("/auth/logout")) {
        return jsonResponse(500, { message: "Server error" });
      }
      return jsonResponse(404, { message: "Not found" });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false")
    );

    await user.click(screen.getByText("Login"));
    await waitFor(() =>
      expect(screen.getByTestId("user")).toHaveTextContent("kabir")
    );
    expect(getStoredTokens()).toEqual({
      accessToken: "acc-live",
      refreshToken: "ref-live",
    });
    expect(screen.getByText("Signed in to Project Camp")).toBeInTheDocument();

    await user.click(screen.getByText("Register"));
    expect(
      await screen.findByText(
        "Account created. Check your inbox to verify your email."
      )
    ).toBeInTheDocument();

    await user.click(screen.getByText("Logout"));
    await waitFor(() =>
      expect(screen.getByTestId("user")).toHaveTextContent("none")
    );
    expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });
  });

  it("enters demo mode and resets demo state cleanly on logout", async () => {
    vi.stubEnv("VITE_AUTH_MODE", "hybrid");
    const user = userEvent.setup();
    const resetSpy = vi.spyOn(demoData, "resetDemoState");
    setStoredTokens({ accessToken: "existing-token" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        if (url.includes("/auth/refresh-token")) {
          // Return 500 rather than 401 to avoid clearing live tokens or keep 401 behavior scoped:
          // Actually let's set stored tokens right after mount settles
          return jsonResponse(401, { message: "Unauthorized" });
        }
        return jsonResponse(401, { message: "Unauthorized" });
      })
    );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false")
    );
    setStoredTokens({ accessToken: "existing-token" });

    await user.click(screen.getByText("Demo"));
    expect(await screen.findByTestId("demo")).toHaveTextContent("true");
    expect(screen.getByTestId("user")).toHaveTextContent("ananya");
    expect(resetSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByText("Logout"));
    expect(screen.getByTestId("demo")).toHaveTextContent("false");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
    expect(resetSpy).toHaveBeenCalledTimes(2);
    expect(getStoredTokens().accessToken).toBe("existing-token");
  });

  it("auto-dismisses toast notifications after 3600ms", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("loading")).toHaveTextContent("false")
    );

    vi.useFakeTimers();
    act(() => {
      screen.getByText("Toast").click();
    });
    expect(screen.getByText("Saved note")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(screen.queryByText("Saved note")).not.toBeInTheDocument();
  });
});
