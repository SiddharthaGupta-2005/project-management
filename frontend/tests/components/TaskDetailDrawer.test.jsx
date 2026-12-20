import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUseAuth, mockFetchAttachmentBlob } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockFetchAttachmentBlob: vi.fn(),
}));

vi.mock("../../src/context/AuthContext.jsx", () => ({
  useAuth: mockUseAuth,
}));

vi.mock("../../src/api/client.js", () => ({
  fetchAttachmentBlob: mockFetchAttachmentBlob,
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
    mockUseAuth.mockReturnValue({ api, notify: notifyMock, isDemo: false });
    mockFetchAttachmentBlob.mockReset();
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

  it("allows member to edit issue fields and subtasks, but hides Delete task", async () => {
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

    expect(await screen.findByLabelText("Title")).toHaveValue("Configure auth");
    expect(screen.getByText("1/2 done")).toBeInTheDocument();
    expect(screen.getByText("auth diagram.png")).toBeInTheDocument();

    // Member CAN edit task and subtasks, but CANNOT delete task
    expect(screen.queryByTitle("Delete task")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("Add a subtask...")).toBeInTheDocument();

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

  it("opens safe raster image blob: URLs via window.open and forces download for non-image blob: attachments", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => ({}));
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    api.getTaskById.mockResolvedValueOnce({
      data: {
        ...baseTask,
        attachments: [
          {
            url: "blob:http://localhost:5173/preview-img",
            mimetype: "image/png",
            size: 128,
          },
          {
            url: "blob:http://localhost:5173/temp-file",
            mimetype: "text/plain",
            size: 128,
          },
        ],
      },
    });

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

    const openBtns = await screen.findAllByRole("button", { name: /Open/i });
    await user.click(openBtns[0]);
    expect(openSpy).toHaveBeenCalledWith(
      "blob:http://localhost:5173/preview-img",
      "_blank",
      "noopener,noreferrer"
    );

    await user.click(openBtns[1]);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(mockFetchAttachmentBlob).not.toHaveBeenCalled();
  });

  it("shows demo preview toast for # placeholder attachments in demo mode", async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ api, notify: notifyMock, isDemo: true });
    api.getTaskById.mockResolvedValueOnce({
      data: {
        ...baseTask,
        attachments: [
          {
            url: "#demo-auth-flow.pdf",
            mimetype: "application/pdf",
            size: 248320,
          },
        ],
      },
    });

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

    const openBtn = await screen.findByRole("button", { name: /Open/i });
    await user.click(openBtn);

    expect(mockFetchAttachmentBlob).not.toHaveBeenCalled();
    expect(notifyMock).toHaveBeenCalledWith(
      "Demo preview: #demo-auth-flow.pdf (no file uploaded in offline demo)",
      "info"
    );
  });

  it("fetches authenticated attachment blob for API URLs and notifies on error", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => ({}));
    const revokeSpy = vi.fn();
    URL.revokeObjectURL = revokeSpy;
    mockFetchAttachmentBlob
      .mockResolvedValueOnce(new Blob(["pngbytes"], { type: "image/png" }))
      .mockRejectedValueOnce(new Error("Forbidden attachment"));

    api.getTaskById.mockResolvedValueOnce({
      data: {
        ...baseTask,
        attachments: [
          {
            url: "/api/v1/tasks/p1/attachments/17000-shot.png",
            mimetype: "image/png",
            size: 4096,
          },
        ],
      },
    });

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

    const openBtn = await screen.findByRole("button", { name: /Open/i });
    await user.click(openBtn);

    await waitFor(() =>
      expect(mockFetchAttachmentBlob).toHaveBeenCalledWith(
        "/api/v1/tasks/p1/attachments/17000-shot.png"
      )
    );
    expect(openSpy).toHaveBeenCalledWith(
      expect.stringContaining("blob:"),
      "_blank",
      "noopener,noreferrer"
    );

    await user.click(openBtn);
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Forbidden attachment", "error")
    );
  });

  it("supports M1 Jira features: Markdown preview, comments with @mentions, activity, links, watch, and attachment delete", async () => {
    const user = userEvent.setup();
    api.getComments = vi.fn().mockResolvedValue({ data: [] });
    api.createComment = vi.fn().mockResolvedValue({
      data: {
        _id: "c1",
        body: "Ping @ananya",
        author: { _id: "u1", username: "ananya", fullName: "Ananya Rao" },
        createdAt: "2026-12-10T12:00:00.000Z",
      },
    });
    api.getTaskActivity = vi.fn().mockResolvedValue({
      data: [
        {
          _id: "a1",
          action: "updated",
          actor: { username: "ananya", fullName: "Ananya Rao" },
          changes: [{ field: "status", from: "todo", to: "in_progress" }],
          createdAt: "2026-12-10T12:00:00.000Z",
        },
      ],
    });
    api.watchTask = vi.fn().mockResolvedValue({ data: { watchers: ["u1"] } });
    api.addIssueLink = vi.fn().mockResolvedValue({ data: {} });
    api.deleteIssueLink = vi.fn().mockResolvedValue({ data: {} });
    api.deleteTaskAttachment = vi.fn().mockResolvedValue({ data: {} });
    api.getTaskById.mockResolvedValue({
      data: {
        ...baseTask,
        links: [
          {
            _id: "lnk1",
            linkType: "blocks",
            direction: "outbound",
            issue: {
              _id: "t3",
              issueKey: "CORE-3",
              title: "Blocked downstream",
              status: "todo",
            },
          },
        ],
      },
    });
    mockUseAuth.mockReturnValue({
      api,
      user: { _id: "u1", username: "ananya" },
      notify: notifyMock,
      isDemo: false,
    });

    render(
      <TaskDetailDrawer
        projectId="p1"
        project={{ _id: "p1", key: "CORE" }}
        allTasks={[
          baseTask,
          { _id: "t2", issueKey: "CORE-2", title: "Target issue" },
        ]}
        taskId="t1"
        role="admin"
        members={members}
        onClose={onCloseMock}
        onChanged={onChangedMock}
      />
    );

    await screen.findByLabelText("Title");

    // Markdown Preview tab
    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(screen.getByText("Set up JWT cookies")).toBeInTheDocument();

    // Watch toggle
    await user.click(screen.getByTitle("Watch issue"));
    await waitFor(() => expect(api.watchTask).toHaveBeenCalledWith("p1", "t1"));

    // Delete attachment
    await user.click(screen.getByLabelText("Delete attachment"));
    await waitFor(() =>
      expect(api.deleteTaskAttachment).toHaveBeenCalledWith(
        "p1",
        "t1",
        "17000-auth%20diagram.png"
      )
    );

    // Existing backend-shaped issue link (lnk.issue) renders and can be removed
    expect(screen.getByText(/CORE-3 Blocked downstream/)).toBeInTheDocument();
    await user.click(screen.getByLabelText("Remove link"));
    await waitFor(() =>
      expect(api.deleteIssueLink).toHaveBeenCalledWith("p1", "t1", "lnk1")
    );

    // Add issue link
    await user.selectOptions(screen.getByLabelText("Target issue"), "t2");
    await user.click(screen.getByRole("button", { name: "Link" }));
    await waitFor(() =>
      expect(api.addIssueLink).toHaveBeenCalledWith("p1", "t1", {
        targetTaskId: "t2",
        linkType: "blocks",
      })
    );

    // Comment with @mention autocomplete
    const commentBox = screen.getByPlaceholderText(/Add a comment/);
    await user.type(commentBox, "Ping @ana");
    await user.click(await screen.findByText("@ananya"));
    await user.click(screen.getByRole("button", { name: "Comment" }));
    await waitFor(() =>
      expect(api.createComment).toHaveBeenCalledWith("p1", "t1", {
        body: "Ping @ananya",
      })
    );

    // Activity tab
    await user.click(screen.getByRole("tab", { name: "Activity" }));
    expect(await screen.findByText("updated")).toBeInTheDocument();

    // Worklogs tab
    api.getWorklogs = vi.fn().mockResolvedValue({ data: [] });
    api.createWorklog = vi.fn().mockResolvedValue({
      data: {
        _id: "wl1",
        timeSpentMinutes: 150,
        description: "Auth refactor",
        author: { _id: "u1", username: "ananya", fullName: "Ananya Rao" },
        createdAt: "2026-12-10T12:00:00.000Z",
      },
    });
    await user.click(screen.getByRole("tab", { name: "Worklogs" }));
    await user.type(screen.getByLabelText("Time spent"), "2h 30m");
    await user.type(
      screen.getByPlaceholderText("Work description (optional)"),
      "Auth refactor"
    );
    await user.click(screen.getByRole("button", { name: "Log work" }));
    await waitFor(() =>
      expect(api.createWorklog).toHaveBeenCalledWith("p1", "t1", {
        timeSpentMinutes: 150,
        description: "Auth refactor",
      })
    );
  });
});
