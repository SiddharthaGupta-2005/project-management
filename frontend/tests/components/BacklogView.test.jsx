import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUseAuth } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
}));

vi.mock("../../src/context/AuthContext.jsx", () => ({
  useAuth: mockUseAuth,
}));

import { BacklogView } from "../../src/components/BacklogView.jsx";

const sprints = [
  { _id: "sp1", name: "Sprint 1", status: "planned" },
];

const tasks = [
  {
    _id: "e1",
    issueKey: "CORE-1",
    issueType: "epic",
    title: "Auth Epic",
    status: "in_progress",
  },
  {
    _id: "t1",
    issueKey: "CORE-2",
    issueType: "story",
    title: "Login UI",
    status: "todo",
    storyPoints: 5,
    epic: { _id: "e1", issueKey: "CORE-1", title: "Auth Epic" },
    sprint: "sp1",
    rank: 1000,
  },
  {
    _id: "t2",
    issueKey: "CORE-3",
    issueType: "task",
    title: "Backlog cleanup",
    status: "todo",
    storyPoints: 3,
    sprint: null,
    rank: 2000,
  },
];

describe("BacklogView", () => {
  let api;
  let notifyMock;
  let onRefreshMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onRefreshMock = vi.fn();
    api = {
      createSprint: vi.fn().mockResolvedValue({ data: { _id: "sp2" } }),
      startSprint: vi.fn().mockResolvedValue({ data: {} }),
      completeSprint: vi.fn().mockResolvedValue({ data: {} }),
      deleteSprint: vi.fn().mockResolvedValue({ data: {} }),
      createTask: vi.fn().mockResolvedValue({ data: { _id: "t3" } }),
      updateTask: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("renders Epics panel, Sprint buckets, filters by Epic, and starts a sprint", async () => {
    const user = userEvent.setup();
    render(
      <BacklogView
        projectId="p1"
        project={{ _id: "p1" }}
        role="project_admin"
        tasks={tasks}
        sprints={sprints}
        onRefresh={onRefreshMock}
        onSelectTask={vi.fn()}
      />
    );

    expect(screen.getByText("Auth Epic")).toBeInTheDocument();
    expect(screen.getByText("Login UI")).toBeInTheDocument();
    expect(screen.getByText("Backlog cleanup")).toBeInTheDocument();

    // Filter by Epic
    await user.click(screen.getByText("Auth Epic"));
    expect(screen.getByText("Login UI")).toBeInTheDocument();
    expect(screen.queryByText("Backlog cleanup")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear Epic filter" }));
    expect(screen.getByText("Backlog cleanup")).toBeInTheDocument();

    // Create sprint
    await user.click(screen.getByRole("button", { name: /Create sprint/ }));
    await waitFor(() =>
      expect(api.createSprint).toHaveBeenCalledWith("p1", { name: "Sprint 2" })
    );

    // Start sprint modal
    await user.click(screen.getByRole("button", { name: "Start sprint" }));
    await user.type(screen.getByLabelText("Sprint goal"), "Ship auth");
    await user.click(screen.getAllByRole("button", { name: "Start sprint" })[1]);
    await waitFor(() => expect(api.startSprint).toHaveBeenCalledTimes(1));
  });

  it("completes active sprint and creates inline issue in backlog", async () => {
    const user = userEvent.setup();
    render(
      <BacklogView
        projectId="p1"
        project={{ _id: "p1" }}
        role="admin"
        tasks={tasks}
        sprints={[{ _id: "sp1", name: "Sprint 1", status: "active" }]}
        onRefresh={onRefreshMock}
        onSelectTask={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "Complete sprint" }));
    expect(screen.getByText(/completed issue\(s\) and/i)).toBeInTheDocument();
    await user.click(
      screen.getAllByRole("button", { name: "Complete sprint" })[1]
    );
    await waitFor(() => expect(api.completeSprint).toHaveBeenCalledTimes(1));

    // Inline create in Backlog
    const backlogInput = screen.getByPlaceholderText(
      "+ Create issue in Backlog..."
    );
    await user.type(backlogInput, "New backlog story");
    const createBtns = screen.getAllByRole("button", { name: "Create" });
    await user.click(createBtns[createBtns.length - 1]);
    await waitFor(() => expect(api.createTask).toHaveBeenCalledTimes(1));
  });
});
