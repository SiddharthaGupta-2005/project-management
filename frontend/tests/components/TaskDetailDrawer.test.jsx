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

import { TaskDetailDrawer } from "../../src/components/TaskDetailDrawer.jsx";

const members = [
  { user: { _id: "u1", username: "ananya", fullName: "Ananya Rao" } },
  { user: { _id: "u2", username: "kabir", fullName: "Kabir Sen" } },
];

const baseTask = {
  _id: "t1",
  title: "Configure auth",
  description: "Set up JWT cookies",
  status: "in_progress",
  assignedTo: { _id: "u1", username: "ananya", fullName: "Ananya Rao" },
  subtasks: [
    { _id: "st1", title: "Sign access token", isCompleted: true },
    { _id: "st2", title: "Rotate refresh token", isCompleted: false },
  ],
  attachments: [
    {
      url: "http://localhost:8000/images/17000-auth%20diagram.png",
      mimetype: "image/png",
      size: 2048,
    },
  ],
  createdAt: "2026-12-10T12:00:00.000Z",
};

describe("TaskDetailDrawer", () => {
  let api;
  let notifyMock;
  let onCloseMock;
  let onChangedMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onCloseMock = vi.fn();
    onChangedMock = vi.fn();
    api = {
      getTaskById: vi.fn().mockResolvedValue({ data: baseTask }),
      updateTask: vi.fn().mockResolvedValue({ data: baseTask }),
      deleteTask: vi.fn().mockResolvedValue({ data: {} }),
      createSubTask: vi.fn().mockResolvedValue({ data: { _id: "st3" } }),
      updateSubTask: vi.fn().mockResolvedValue({ data: {} }),
      deleteSubTask: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("closes drawer and notifies user if initial getTaskById fails", async () => {
    api.getTaskById.mockRejectedValueOnce(new Error("Task not found"));

    render(
      <TaskDetailDrawer
        projectId="p1"
        taskId="t1"
        role="admin"
        members={members}
        onClose={onCloseMock}
        onChanged={onChangedMock}
      />
    );

    expect(screen.getByText("Loading task details...")).toBeInTheDocument();
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Task not found", "error")
    );
    expect(onCloseMock).toHaveBeenCalledTimes(1);
  });

  it("renders read-only view for member and allows toggling subtask completion only", async () => {
    const user = userEvent.setup();
    render(
      <TaskDetailDrawer
        projectId="p1"
        taskId="t1"
        role="member"
        members={members}
        onClose={onCloseMock}
        onChanged={onChangedMock}
      />
    );

    expect(
      await screen.findByRole("heading", { name: "Configure auth" })
    ).toBeInTheDocument();
    expect(screen.getByText("1/2 done")).toBeInTheDocument();
    expect(screen.getByText("auth diagram.png")).toBeInTheDocument();

    // Member cannot edit task, delete task, add subtasks, delete subtasks, or upload attachments
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete task")).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Add a subtask...")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Delete subtask")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Upload additional attachments")
    ).not.toBeInTheDocument();

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[1]);
    expect(api.updateSubTask).toHaveBeenCalledWith("p1", "st2", {
      isCompleted: true,
    });
  });

  it("allows project_admin to update task fields, add/delete subtasks, upload attachments, and delete task", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm");

    render(
      <TaskDetailDrawer
        projectId="p1"
        taskId="t1"
        role="project_admin"
        members={members}
        onClose={onCloseMock}
        onChanged={onChangedMock}
      />
    );

    const titleInput = await screen.findByLabelText("Title");
    await user.clear(titleInput);
    await user.type(titleInput, "Configure auth v2");
    await user.selectOptions(screen.getByLabelText("Status"), "done");
    await user.click(screen.getByRole("button", { name: "Save task changes" }));

    await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));
    const formData = api.updateTask.mock.calls[0][2];
    expect(formData.get("title")).toBe("Configure auth v2");
    expect(formData.get("status")).toBe("done");
    expect(notifyMock).toHaveBeenCalledWith("Task updated", "success");
    expect(onChangedMock).toHaveBeenCalledTimes(1);

    // Upload additional attachment
    const extraFileInput = screen.getByLabelText(
      /Upload additional attachments/
    );
    await user.upload(
      extraFileInput,
      new File(["data"], "extra.txt", { type: "text/plain" })
    );
    await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(2));
    expect(api.updateTask.mock.calls[1][2].getAll("attachments")).toHaveLength(
      1
    );

    // Add subtask (ignores blank title)
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(api.createSubTask).not.toHaveBeenCalled();

    await user.type(
      screen.getByPlaceholderText("Add a subtask..."),
      "Add unit tests"
    );
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(api.createSubTask).toHaveBeenCalledWith("p1", "t1", {
      title: "Add unit tests",
    });

    // Delete subtask
    await user.click(screen.getAllByLabelText("Delete subtask")[0]);
    expect(api.deleteSubTask).toHaveBeenCalledWith("p1", "st1");

    // Delete task: cancel then confirm
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByTitle("Delete task"));
    expect(api.deleteTask).not.toHaveBeenCalled();

    confirmSpy.mockReturnValueOnce(true);
    await user.click(screen.getByTitle("Delete task"));
    await waitFor(() =>
      expect(api.deleteTask).toHaveBeenCalledWith("p1", "t1")
    );
    expect(onCloseMock).toHaveBeenCalled();
  });

  it("closes on Escape key and backdrop click", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <TaskDetailDrawer
        projectId="p1"
        taskId="t1"
        role="admin"
        members={members}
        onClose={onCloseMock}
        onChanged={onChangedMock}
      />
    );

    await screen.findByLabelText("Title");
    await user.keyboard("{Escape}");
    expect(onCloseMock).toHaveBeenCalledTimes(1);

    await user.click(container.querySelector(".drawer-backdrop"));
    expect(onCloseMock).toHaveBeenCalledTimes(2);
  });
});
