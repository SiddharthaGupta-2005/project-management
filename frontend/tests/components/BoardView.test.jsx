import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BoardView } from "../../src/components/BoardView.jsx";

const columns = [
  { id: "todo", name: "To Do", category: "todo", wipLimit: null, order: 0 },
  {
    id: "in_progress",
    name: "In Progress",
    category: "in_progress",
    wipLimit: 1,
    order: 1,
  },
  { id: "done", name: "Done", category: "done", wipLimit: null, order: 2 },
];

const tasks = [
  {
    _id: "t1",
    issueKey: "CORE-1",
    issueType: "story",
    priority: "high",
    title: "Build board",
    status: "in_progress",
    storyPoints: 5,
    labels: ["frontend", "jira"],
    epic: { _id: "e1", issueKey: "CORE-0", title: "Epic One" },
    subtaskCount: 3,
    completedSubtaskCount: 2,
    commentCount: 4,
    dueDate: "2020-01-01T00:00:00.000Z",
    assignedTo: { _id: "u1", username: "ananya", fullName: "Ananya Rao" },
    rank: 1000,
  },
  {
    _id: "t2",
    issueKey: "CORE-2",
    issueType: "bug",
    priority: "highest",
    title: "Fix WIP warning",
    status: "in_progress",
    storyPoints: 2,
    labels: [],
    assignedTo: null,
    rank: 2000,
  },
];

describe("BoardView", () => {
  it("renders Jira cards, WIP exceeded warning, and supports accessible quick-move and DnD", async () => {
    const user = userEvent.setup();
    const onSelectTask = vi.fn();
    const onMoveTask = vi.fn();

    render(
      <BoardView
        columns={columns}
        tasks={tasks}
        onSelectTask={onSelectTask}
        onMoveTask={onMoveTask}
        canEdit={true}
        swimlane="none"
      />
    );

    expect(screen.getByText("CORE-1")).toBeInTheDocument();
    expect(screen.getByText("CORE-0")).toBeInTheDocument();
    expect(screen.getByText("frontend")).toBeInTheDocument();
    expect(screen.getByText("✓ 2/3")).toBeInTheDocument();
    expect(screen.getByText("💬 4")).toBeInTheDocument();
    expect(screen.getByText("2/1")).toHaveClass("exceeded");

    // Accessible quick-move select
    await user.selectOptions(
      screen.getByLabelText("Move CORE-1 status"),
      "done"
    );
    expect(onMoveTask).toHaveBeenCalledWith("t1", "done", null, null);
    expect(onSelectTask).not.toHaveBeenCalled();

    // Drag and drop onto Done column
    const card = screen.getByText("Build board").closest("article");
    const doneCol = document.querySelector('[data-column-id="done"]');
    fireEvent.dragStart(card);
    fireEvent.dragOver(doneCol);
    fireEvent.drop(doneCol);
    expect(onMoveTask).toHaveBeenCalledWith("t1", "done", null, null);
  });

  it("groups cards by assignee, epic, and priority swimlanes", () => {
    const { rerender } = render(
      <BoardView
        columns={columns}
        tasks={tasks}
        onSelectTask={vi.fn()}
        onMoveTask={vi.fn()}
        canEdit={false}
        swimlane="assignee"
      />
    );

    expect(screen.getByText("Ananya Rao")).toBeInTheDocument();
    expect(screen.getByText("Unassigned")).toBeInTheDocument();

    rerender(
      <BoardView
        columns={columns}
        tasks={tasks}
        onSelectTask={vi.fn()}
        onMoveTask={vi.fn()}
        canEdit={false}
        swimlane="epic"
      />
    );
    expect(screen.getByText("CORE-0 Epic One")).toBeInTheDocument();
    expect(screen.getByText("No Epic")).toBeInTheDocument();

    rerender(
      <BoardView
        columns={columns}
        tasks={tasks}
        onSelectTask={vi.fn()}
        onMoveTask={vi.fn()}
        canEdit={false}
        swimlane="priority"
      />
    );
    expect(screen.getByText("Highest")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
  });
});
