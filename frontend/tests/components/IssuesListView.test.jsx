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

import { IssuesListView } from "../../src/components/IssuesListView.jsx";

const tasks = [
  {
    _id: "t1",
    issueKey: "CORE-1",
    issueType: "bug",
    priority: "highest",
    title: "Fix crash",
    status: "todo",
    storyPoints: 3,
  },
  {
    _id: "t2",
    issueKey: "CORE-2",
    issueType: "task",
    priority: "low",
    title: "Write docs",
    status: "done",
    storyPoints: 1,
  },
];

describe("IssuesListView", () => {
  let api;
  let notifyMock;
  let onRefreshMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onRefreshMock = vi.fn();
    api = {
      getFilters: vi.fn().mockResolvedValue({ data: [] }),
      createFilter: vi.fn().mockResolvedValue({ data: { _id: "f1" } }),
      searchIssues: vi.fn().mockResolvedValue({ data: [tasks[0]] }),
      bulkUpdateTasks: vi.fn().mockResolvedValue({ data: { updatedCount: 1 } }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("switches to JQL mode, runs JQL search, handles invalid JQL error, and saves filter", async () => {
    const user = userEvent.setup();
    render(
      <IssuesListView
        projectId="p1"
        project={{ _id: "p1" }}
        role="admin"
        tasks={tasks}
        sprints={[]}
        members={[]}
        onSelectTask={vi.fn()}
        onRefresh={onRefreshMock}
      />
    );

    expect(screen.getByText("Fix crash")).toBeInTheDocument();
    expect(screen.getByText("Write docs")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "JQL" }));
    await user.type(screen.getByLabelText("JQL query"), "type = bug");
    await user.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() =>
      expect(api.searchIssues).toHaveBeenCalledWith({
        projectId: "p1",
        jql: "type = bug",
      })
    );
    expect(screen.getByText("Fix crash")).toBeInTheDocument();
    expect(screen.queryByText("Write docs")).not.toBeInTheDocument();

    // Error banner on invalid JQL
    api.searchIssues.mockRejectedValueOnce(new Error("Unexpected token at col 5"));
    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unexpected token at col 5"
    );

    // Save filter modal
    await user.click(screen.getByRole("button", { name: "Save filter" }));
    await user.type(screen.getByLabelText("Filter name"), "Critical Bugs");
    await user.click(screen.getAllByRole("button", { name: "Save filter" })[1]);
    await waitFor(() => expect(api.createFilter).toHaveBeenCalledTimes(1));
  });

  it("supports multi-select bulk status update", async () => {
    const user = userEvent.setup();
    render(
      <IssuesListView
        projectId="p1"
        project={{ _id: "p1" }}
        role="member"
        tasks={tasks}
        sprints={[]}
        members={[]}
        onSelectTask={vi.fn()}
        onRefresh={onRefreshMock}
      />
    );

    await user.click(screen.getByLabelText("Select CORE-1"));
    expect(screen.getByText(/selected/i)).toHaveTextContent("1 selected");
    await user.selectOptions(
      screen.getByLabelText("Bulk status value"),
      "done"
    );
    await user.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() =>
      expect(api.bulkUpdateTasks).toHaveBeenCalledWith("p1", {
        taskIds: ["t1"],
        action: "update",
        updates: { status: "done" },
      })
    );
  });
});
