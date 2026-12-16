import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THEMES, getAccent } from "../src/utils/theme.js";

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("frontend DOM bootstrap (src/main.jsx)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.resetModules();
  });

  it("applies stored accent theme and mounts ErrorBoundary + AuthProvider + App into #root", async () => {
    const tealHex = THEMES.find(([name]) => name === "Teal")[1];
    localStorage.setItem("project-camp-accent", tealHex);

    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    await import("../src/main.jsx");

    expect(getAccent()).toBe(tealHex);
    expect(
      await screen.findByRole("heading", { name: "Sign in" })
    ).toBeInTheDocument();
    expect(root.innerHTML).not.toBe("");
  });

  it("renders ErrorBoundary fallback when window path is unknown or child fails after bootstrap", async () => {
    window.history.replaceState({}, "", "/unknown-bootstrap-route");
    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
    );

    await import("../src/main.jsx");

    expect(
      await screen.findByRole("heading", { name: "404 — Page not found" })
    ).toBeInTheDocument();
  });
});
