import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUseAuth, mockSetDemoUserRole } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockSetDemoUserRole: vi.fn(),
}));

vi.mock("../../src/context/AuthContext.jsx", () => ({
  useAuth: mockUseAuth,
}));

vi.mock("../../src/api/demoData.js", () => ({
  setDemoUserRole: mockSetDemoUserRole,
}));

import { WorkspacePage } from "../../src/pages/WorkspacePage.jsx";

describe("WorkspacePage", () => {
  let api;
  let notifyMock;
  let logoutMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    logoutMock = vi.fn();
    api = {
      healthCheck: vi.fn().mockResolvedValue({ data: { status: "OK" } }),
      getProjects: vi.fn().mockResolvedValue({
        data: [
          {
            project: {
              _id: "p1",
              name: "Alpha Launch",
              description: "First project",
              members: 2,
            },
            role: "admin",
          },
          {
            project: {
              _id: "p2",
              name: "Docs Portal",
              description: "Member project",
              members: 3,
            },
            role: "member",
          },
        ],
      }),
      getTasks: vi.fn().mockResolvedValue({
        data: [
          {
            _id: "t1",
            title: "Ship tests",
            status: "todo",
            attachments: [],
            createdAt: "2026-12-10T12:00:00.000Z",
          },
        ],
      }),
      getNotes: vi.fn().mockResolvedValue({
        data: [
          {
            _id: "n1",
            content: "Initial architecture note",
            createdBy: { fullName: "Ananya Rao", username: "ananya" },
            createdAt: "2026-12-10T12:00:00.000Z",
          },
        ],
      }),
      getMembers: vi.fn().mockResolvedValue({
        data: [
          {
            user: {
              _id: "u1",
              username: "ananya",
              fullName: "Ananya Rao",
              email: "ananya@test.com",
            },
            role: "admin",
            createdAt: "2026-12-10T12:00:00.000Z",
          },
        ],
      }),
      createProject: vi.fn().mockResolvedValue({
        data: { _id: "p3", name: "Gamma" },
      }),
    };

    mockUseAuth.mockReturnValue({
      api,
      isDemo: false,
      notify: notifyMock,
      logout: logoutMock,
      user: {
        _id: "u1",
        username: "ananya",
        fullName: "Ananya Rao",
        email: "ananya@test.com",
        isEmailVerified: true,
      },
    });
  });

  it("loads projects, counts, health indicator, and switches tabs and projects", async () => {
    const user = userEvent.setup();
    render(<WorkspacePage />);

    expect(
      await screen.findByRole("heading", { name: "Alpha Launch" })
    ).toBeInTheDocument();
    expect(screen.getByText("API connected")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Settings/ })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Notes/ }));
    expect(screen.getByText("Initial architecture note")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Members/ }));
    expect(
      screen.getByRole("cell", { name: "ananya@test.com" })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Settings/ }));
    expect(screen.getByText("Project Details")).toBeInTheDocument();

    // Switching to member project hides Settings tab and resets active tab to Tasks
    await user.click(screen.getByRole("button", { name: /Docs Portal/ }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Docs Portal" })
      ).toBeInTheDocument()
    );
    expect(
      screen.queryByRole("tab", { name: /Settings/ })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /Tasks/ })
    ).toHaveAttribute("aria-selected", "true");
  });

  it("shows empty project welcome screen, API unreachable badge, and creates a new project", async () => {
    const user = userEvent.setup();
    api.getProjects.mockResolvedValueOnce({ data: [] });
    api.healthCheck.mockRejectedValueOnce(new Error("Network error"));

    render(<WorkspacePage />);

    expect(
      await screen.findByText("Welcome to Project Camp")
    ).toBeInTheDocument();
    expect(screen.getByText("API unreachable")).toBeInTheDocument();

    api.getProjects.mockResolvedValueOnce({
      data: [{ project: { _id: "p3", name: "Gamma", members: 1 }, role: "admin" }],
    });

    await user.click(
      screen.getAllByRole("button", { name: "Create project" })[1]
    );
    await user.type(screen.getByLabelText("Project name"), "  Gamma  ");
    await user.type(screen.getByLabelText("Description"), "  New rollout ");
    await user.click(
      screen
        .getByRole("dialog")
        .querySelector('button[type="submit"]')
    );

    await waitFor(() =>
      expect(api.createProject).toHaveBeenCalledWith({
        name: "Gamma",
        description: "New rollout",
      })
    );
    expect(notifyMock).toHaveBeenCalledWith("Project created", "success");
    expect(
      await screen.findByRole("heading", { name: "Gamma" })
    ).toBeInTheDocument();
  });

  it("handles demo role switcher and resets from Settings tab when demoted to member", async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({
      api,
      isDemo: true,
      notify: notifyMock,
      logout: logoutMock,
      user: { _id: "u1", username: "ananya", email: "ananya@test.com" },
    });

    render(<WorkspacePage />);
    expect(await screen.findByText("Demo mode. View as:")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Settings/ }));
    expect(screen.getByText("Project Details")).toBeInTheDocument();

    api.getProjects.mockResolvedValueOnce({
      data: [
        {
          project: { _id: "p1", name: "Alpha Launch", members: 2 },
          role: "member",
        },
      ],
    });

    const roleSwitcher = screen.getByText("Demo mode. View as:").parentElement;
    await user.click(roleSwitcher.querySelector("button:nth-child(3)"));

    expect(mockSetDemoUserRole).toHaveBeenCalledWith("p1", "member");
    await waitFor(() =>
      expect(
        screen.queryByRole("tab", { name: /Settings/ })
      ).not.toBeInTheDocument()
    );
    expect(notifyMock).toHaveBeenCalledWith("Switched demo role to Member");
  });

  it("notifies errors when project creation or resource loading fails and opens AccountModal", async () => {
    const user = userEvent.setup();
    api.getTasks.mockRejectedValueOnce(new Error("Tasks unavailable"));

    render(<WorkspacePage />);
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Tasks unavailable", "error")
    );

    await user.click(screen.getByTitle("Account settings"));
    expect(screen.getByText("Account & Security")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Account & Security")).not.toBeInTheDocument();
  });
});
