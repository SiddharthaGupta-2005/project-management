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

import { TasksView } from "../../src/components/TasksView.jsx";

const sampleMembers = [
  { user: { _id: "u1", username: "ananya", fullName: "Ananya Rao" }, role: "admin" },
  { user: { _id: "u2", username: "kabir", fullName: "Kabir Sen" }, role: "member" },
];

const sampleTasks = [
  {
    _id: "t1",
    title: "Setup Vitest",
    description: "Configure jsdom runner",
    status: "todo",
    assignedTo: { _id: "u1", username: "ananya", fullName: "Ananya Rao" },
    attachments: [{ url: "http://localhost/spec.pdf", mimetype: "application/pdf", size: 1200 }],
    createdAt: "2026-12-10T12:00:00.000Z",
  },
  {
    _id: "t2",
    title: "Audit RBAC",
    description: "Verify member guards",
    status: "in_progress",
    assignedTo: { _id: "u2", username: "kabir", fullName: "Kabir Sen" },
    attachments: [],
    createdAt: "2026-12-11T12:00:00.000Z",
  },
  {
    _id: "t3",
    title: "Deploy release",
    description: "",
    status: "done",
    assignedTo: null,
    attachments: [],
    createdAt: "2026-12-12T12:00:00.000Z",
  },
];

describe("TasksView", () => {
  let api;
  let notifyMock;
  let onRefreshMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onRefreshMock = vi.fn();
    api = {
      createTask: vi.fn().mockResolvedValue({ data: { _id: "t4" } }),
      getTaskById: vi.fn().mockResolvedValue({
        data: { ...sampleTasks[0], subtasks: [] },
      }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("renders tasks on Kanban board, toggles List view, and filters by search and status", async () => {
    const user = userEvent.setup();
    render(
      <TasksView
        projectId="p1"
        role="admin"
        tasks={sampleTasks}
        members={sampleMembers}
        onRefresh={onRefreshMock}
      />
    );

    expect(screen.getByText("Setup Vitest")).toBeInTheDocument();
    expect(screen.getByText("Audit RBAC")).toBeInTheDocument();
    expect(screen.getByText("Deploy release")).toBeInTheDocument();

    // Search by assignee username
    await user.type(screen.getByPlaceholderText("Search tasks..."), "kabir");
    expect(screen.queryByText("Setup Vitest")).not.toBeInTheDocument();
    expect(screen.getByText("Audit RBAC")).toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText("Search tasks..."));
    await user.selectOptions(
      screen.getByLabelText("Filter by status"),
      "done"
    );
    expect(screen.getByText("Deploy release")).toBeInTheDocument();
    expect(screen.queryByText("Setup Vitest")).not.toBeInTheDocument();

    // Switch to List view
    await user.selectOptions(screen.getByLabelText("Filter by status"), "all");
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Unassigned")).toBeInTheDocument();

    // No matches empty state
    await user.type(
      screen.getByPlaceholderText("Search tasks..."),
      "nonexistent-query"
    );
    expect(screen.getByText("No tasks match this view")).toBeInTheDocument();
    expect(
      screen.getByText("Try clearing your search or status filter.")
    ).toBeInTheDocument();
  });

  it("shows empty project state and allows member role to create issues", () => {
    render(
      <TasksView
        projectId="p1"
        role="member"
        tasks={[]}
        members={sampleMembers}
        onRefresh={onRefreshMock}
      />
    );

    expect(screen.getByText("No tasks match this view")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Create your first task to organize work and subtasks for this project."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /New task/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Create task/ })
    ).toBeInTheDocument();
  });

  it("hides create button for unknown role and supports optimistic move with revert on error", async () => {
    const user = userEvent.setup();
    api.reorderTask = vi
      .fn()
      .mockRejectedValueOnce(new Error("Move failed"));

    const { rerender } = render(
      <TasksView
        projectId="p1"
        role="unknown"
        tasks={[]}
        members={sampleMembers}
        onRefresh={onRefreshMock}
      />
    );
    expect(
      screen.queryByRole("button", { name: /New task/ })
    ).not.toBeInTheDocument();

    rerender(
      <TasksView
        projectId="p1"
        role="member"
        tasks={sampleTasks}
        members={sampleMembers}
        onRefresh={onRefreshMock}
      />
    );

    const moveSelect = screen.getAllByLabelText(/Move .* status/i)[0];
    await user.selectOptions(moveSelect, "done");
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Move failed", "error")
    );
  });

  it("creates a task with FormData including attachments and handles API errors", async () => {
    const user = userEvent.setup();
    render(
      <TasksView
        projectId="p1"
        role="project_admin"
        tasks={sampleTasks}
        members={sampleMembers}
        onRefresh={onRefreshMock}
      />
    );

    await user.click(screen.getByRole("button", { name: /New task/ }));
    await user.type(screen.getByLabelText("Title"), "  New feature  ");
    await user.type(screen.getByLabelText("Description"), "  Details here  ");
    await user.selectOptions(screen.getByLabelText("Status"), "in_progress");
    await user.selectOptions(screen.getByLabelText("Assignee"), "u2");

    const fileInput = screen.getByLabelText(/Attachments/);
    const file = new File(["pdf"], "design.pdf", { type: "application/pdf" });
    await user.upload(fileInput, file);
    expect(screen.getByText(/1 file\(s\) selected: design\.pdf/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() => expect(api.createTask).toHaveBeenCalledTimes(1));
    const [projId, fd] = api.createTask.mock.calls[0];
    expect(projId).toBe("p1");
    expect(fd.get("title")).toBe("New feature");
    expect(fd.get("description")).toBe("Details here");
    expect(fd.get("status")).toBe("in_progress");
    expect(fd.get("assignedTo")).toBe("u2");
    expect(fd.getAll("attachments")).toHaveLength(1);
    expect(notifyMock).toHaveBeenCalledWith("Task created", "success");
    expect(onRefreshMock).toHaveBeenCalledTimes(1);

    // Error handling path
    api.createTask.mockRejectedValueOnce(new Error("Upload limit exceeded"));
    await user.click(screen.getByRole("button", { name: /New task/ }));
    await user.type(screen.getByLabelText("Title"), "Retry task");
    await user.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Upload limit exceeded", "error")
    );
  });

  it("opens TaskDetailDrawer when clicking a task card", async () => {
    const user = userEvent.setup();
    render(
      <TasksView
        projectId="p1"
        role="admin"
        tasks={sampleTasks}
        members={sampleMembers}
        onRefresh={onRefreshMock}
      />
    );

    await user.click(screen.getByText("Setup Vitest"));
    expect(await screen.findByDisplayValue("Setup Vitest")).toBeInTheDocument();
  });
});
