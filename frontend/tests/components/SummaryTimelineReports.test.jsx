import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUseAuth } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
}));

vi.mock("../../src/context/AuthContext.jsx", () => ({
  useAuth: mockUseAuth,
}));

import { SummaryView } from "../../src/components/SummaryView.jsx";
import { TimelineView } from "../../src/components/TimelineView.jsx";
import { ReportsView } from "../../src/components/ReportsView.jsx";

describe("SummaryView, TimelineView, and ReportsView", () => {
  let api;
  let notifyMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    api = {
      getProjectSummary: vi.fn().mockResolvedValue({
        data: {
          totalIssues: 2,
          byCategory: { todo: 0, in_progress: 1, done: 1 },
          byPriority: { highest: 1, high: 0, medium: 1, low: 0, lowest: 0 },
          overdueCount: 0,
        },
      }),
      getProjectActivity: vi.fn().mockResolvedValue({
        data: [
          {
            _id: "a1",
            action: "updated",
            actor: { username: "ananya", fullName: "Ananya Rao" },
            task: { issueKey: "CORE-1" },
            createdAt: "2026-12-12T10:00:00.000Z",
          },
        ],
      }),
      updateTask: vi.fn().mockResolvedValue({ data: {} }),
      getBurndownReport: vi.fn().mockResolvedValue({
        data: {
          series: [
            { date: "2026-12-04", idealRemaining: 10, actualRemaining: 10 },
            { date: "2026-12-10", idealRemaining: 5, actualRemaining: 4 },
          ],
        },
      }),
      getVelocityReport: vi.fn().mockResolvedValue({
        data: [
          { sprintId: "sp1", name: "Sprint 1", committedPoints: 10, completedPoints: 8 },
        ],
      }),
      getCumulativeReport: vi.fn().mockResolvedValue({
        data: [{ date: "2026-12-12", todo: 1, in_progress: 2, done: 3 }],
      }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("renders SummaryView SVG donut, priority breakdown, workload, and activity", async () => {
    render(
      <SummaryView
        projectId="p1"
        project={{ _id: "p1" }}
        tasks={[
          { _id: "t1", status: "done", priority: "highest", assignedTo: { _id: "u1", fullName: "Ananya Rao" } },
          { _id: "t2", status: "in_progress", priority: "medium", assignedTo: null },
        ]}
      />
    );

    expect(screen.getByRole("img", { name: "Status distribution" })).toBeInTheDocument();
    expect(screen.getByText("Priority Breakdown")).toBeInTheDocument();
    expect(screen.getByText("Team Workload")).toBeInTheDocument();
    expect(await screen.findByText("CORE-1")).toBeInTheDocument();
  });

  it("renders TimelineView Epics, expands child issues, and updates dates", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    render(
      <TimelineView
        projectId="p1"
        project={{ _id: "p1" }}
        role="admin"
        sprints={[{ _id: "sp1", name: "Sprint 1", status: "active", startDate: "2026-12-01", endDate: "2026-12-14" }]}
        tasks={[
          {
            _id: "e1",
            issueKey: "CORE-1",
            issueType: "epic",
            title: "Auth Epic",
            status: "in_progress",
            startDate: "2026-12-01T00:00:00.000Z",
            dueDate: "2026-12-20T00:00:00.000Z",
          },
          {
            _id: "t1",
            issueKey: "CORE-2",
            issueType: "story",
            title: "Child Story",
            status: "done",
            epic: "e1",
            startDate: "2026-12-02T00:00:00.000Z",
            dueDate: "2026-12-10T00:00:00.000Z",
          },
        ]}
        onSelectTask={vi.fn()}
        onRefresh={onRefresh}
      />
    );

    expect(screen.getByText("Auth Epic")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Toggle Auth Epic"));
    expect(screen.getByText("Child Story")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Week" }));
    fireEvent.change(screen.getByLabelText("Auth Epic start date"), {
      target: { value: "2026-12-03" },
    });
    await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));
  });

  it("renders ReportsView Burndown SVG, Velocity bars, and Cumulative table", async () => {
    render(
      <ReportsView
        projectId="p1"
        project={{ _id: "p1", projectType: "scrum" }}
        sprints={[{ _id: "sp2", name: "Sprint 2", status: "active" }]}
      />
    );

    expect(
      await screen.findByRole("img", { name: "Sprint burndown chart" })
    ).toBeInTheDocument();
    expect(screen.getByText("Sprint 1")).toBeInTheDocument();
    expect(screen.getByText("8/10")).toBeInTheDocument();
    expect(screen.getByText("2026-12-12")).toBeInTheDocument();
  });
});
