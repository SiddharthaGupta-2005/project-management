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

import { NotesView } from "../../src/components/NotesView.jsx";

const sampleNotes = [
  {
    _id: "n1",
    content: "Keep roles project-scoped",
    createdBy: { username: "ananya", fullName: "Ananya Rao" },
    createdAt: "2026-12-10T12:00:00.000Z",
  },
];

describe("NotesView", () => {
  let api;
  let notifyMock;
  let onRefreshMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onRefreshMock = vi.fn();
    api = {
      createNote: vi.fn().mockResolvedValue({ data: {} }),
      updateNote: vi.fn().mockResolvedValue({ data: {} }),
      deleteNote: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("shows different empty state messages for admin vs non-admin roles", () => {
    const { rerender } = render(
      <NotesView
        projectId="p1"
        role="admin"
        notes={[]}
        onRefresh={onRefreshMock}
      />
    );
    expect(screen.getByText("No project notes yet")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Write first note/ })
    ).toBeInTheDocument();

    rerender(
      <NotesView
        projectId="p1"
        role="project_admin"
        notes={[]}
        onRefresh={onRefreshMock}
      />
    );
    expect(
      screen.getByText(
        "Project Admins and Members can read notes published by the project Admin."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Write first note/ })
    ).not.toBeInTheDocument();
  });

  it("lets admin publish, edit, and delete notes, and hides actions for member", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm");

    const { rerender } = render(
      <NotesView
        projectId="p1"
        role="admin"
        notes={sampleNotes}
        onRefresh={onRefreshMock}
      />
    );

    // Create note
    await user.click(screen.getByRole("button", { name: /New note/ }));
    await user.type(screen.getByLabelText("Note content"), "  New spec note ");
    await user.click(screen.getByRole("button", { name: "Publish note" }));
    expect(api.createNote).toHaveBeenCalledWith("p1", {
      content: "New spec note",
    });
    expect(notifyMock).toHaveBeenCalledWith("Note added", "success");

    // Edit note
    await user.click(screen.getByTitle("Edit note"));
    const input = screen.getByLabelText("Note content");
    expect(input).toHaveValue("Keep roles project-scoped");
    await user.clear(input);
    await user.type(input, "Updated decision");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(api.updateNote).toHaveBeenCalledWith("p1", "n1", {
      content: "Updated decision",
    });
    expect(notifyMock).toHaveBeenCalledWith("Note updated", "success");

    // Delete note cancel then confirm
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByTitle("Delete note"));
    expect(api.deleteNote).not.toHaveBeenCalled();

    confirmSpy.mockReturnValueOnce(true);
    await user.click(screen.getByTitle("Delete note"));
    await waitFor(() =>
      expect(api.deleteNote).toHaveBeenCalledWith("p1", "n1")
    );
    expect(notifyMock).toHaveBeenCalledWith("Note deleted");

    // Member sees note without CRUD controls
    rerender(
      <NotesView
        projectId="p1"
        role="member"
        notes={sampleNotes}
        onRefresh={onRefreshMock}
      />
    );
    expect(screen.queryByTitle("Edit note")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete note")).not.toBeInTheDocument();
  });

  it("notifies errors when saving or deleting fails", async () => {
    const user = userEvent.setup();
    api.createNote.mockRejectedValueOnce(new Error("Forbidden"));
    render(
      <NotesView
        projectId="p1"
        role="admin"
        notes={[]}
        onRefresh={onRefreshMock}
      />
    );

    await user.click(screen.getByRole("button", { name: /New note/ }));
    await user.type(screen.getByLabelText("Note content"), "Test");
    await user.click(screen.getByRole("button", { name: "Publish note" }));
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Forbidden", "error")
    );
  });
});
