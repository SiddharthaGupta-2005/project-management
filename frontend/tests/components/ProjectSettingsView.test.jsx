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

import { ProjectSettingsView } from "../../src/components/ProjectSettingsView.jsx";

describe("ProjectSettingsView", () => {
  let api;
  let notifyMock;
  let onUpdatedMock;
  let onDeletedMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onUpdatedMock = vi.fn();
    onDeletedMock = vi.fn();
    api = {
      updateProject: vi.fn().mockResolvedValue({ data: {} }),
      deleteProject: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("updates project name and description and syncs when project prop changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ProjectSettingsView
        project={{ _id: "p1", name: "Alpha", description: "Old desc" }}
        onUpdated={onUpdatedMock}
        onDeleted={onDeletedMock}
      />
    );

    expect(screen.getByText("Theme colour")).toBeInTheDocument();
    const nameInput = screen.getByLabelText("Project name");
    const descInput = screen.getByLabelText("Description");

    await user.clear(nameInput);
    await user.type(nameInput, "Alpha v2");
    await user.clear(descInput);
    await user.type(descInput, "Updated desc");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(api.updateProject).toHaveBeenCalledWith("p1", {
      name: "Alpha v2",
      description: "Updated desc",
    });
    expect(notifyMock).toHaveBeenCalledWith("Project updated", "success");
    expect(onUpdatedMock).toHaveBeenCalledTimes(1);

    rerender(
      <ProjectSettingsView
        project={{ _id: "p2", name: "Beta", description: "Second project" }}
        onUpdated={onUpdatedMock}
        onDeleted={onDeletedMock}
      />
    );
    expect(screen.getByLabelText("Project name")).toHaveValue("Beta");
    expect(screen.getByLabelText("Description")).toHaveValue("Second project");
  });

  it("confirms and deletes project or cancels cleanly", async () => {
    const user = userEvent.setup();
    render(
      <ProjectSettingsView
        project={{ _id: "p1", name: "Alpha", description: "" }}
        onUpdated={onUpdatedMock}
        onDeleted={onDeletedMock}
      />
    );

    await user.click(screen.getByRole("button", { name: "Delete project" }));
    expect(screen.getByText("Delete project?")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Delete project?")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete project" }));
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));

    await waitFor(() => expect(api.deleteProject).toHaveBeenCalledWith("p1"));
    expect(notifyMock).toHaveBeenCalledWith("Project deleted");
    expect(onDeletedMock).toHaveBeenCalledTimes(1);
  });

  it("notifies errors when update or delete fails", async () => {
    const user = userEvent.setup();
    api.updateProject.mockRejectedValueOnce(new Error("Duplicate name"));
    api.deleteProject.mockRejectedValueOnce(new Error("Delete failed"));

    render(
      <ProjectSettingsView
        project={{ _id: "p1", name: "Alpha", description: "" }}
        onUpdated={onUpdatedMock}
        onDeleted={onDeletedMock}
      />
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Duplicate name", "error")
    );

    await user.click(screen.getByRole("button", { name: "Delete project" }));
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Delete failed", "error")
    );
  });

  it("manages workflow columns and project labels", async () => {
    const user = userEvent.setup();
    api.updateWorkflow = vi.fn().mockResolvedValue({ data: {} });
    api.updateLabels = vi.fn().mockResolvedValue({ data: {} });

    render(
      <ProjectSettingsView
        project={{
          _id: "p1",
          key: "CORE",
          name: "Alpha",
          projectType: "scrum",
          labels: ["backend"],
        }}
        onUpdated={onUpdatedMock}
        onDeleted={onDeletedMock}
      />
    );

    expect(screen.getByText("CORE")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("New column name..."), "QA");
    await user.click(screen.getByRole("button", { name: "Add column" }));
    await user.click(screen.getByRole("button", { name: "Save workflow" }));

    await waitFor(() => expect(api.updateWorkflow).toHaveBeenCalledTimes(1));
    expect(api.updateWorkflow.mock.calls[0][1].workflowColumns.some((c) => c.name === "QA")).toBe(true);

    await user.type(screen.getByPlaceholderText("Add project label..."), "urgent");
    await user.click(screen.getByRole("button", { name: "Add label" }));
    await user.click(screen.getByRole("button", { name: "Save labels" }));

    await waitFor(() =>
      expect(api.updateLabels).toHaveBeenCalledWith("p1", {
        labels: ["backend", "urgent"],
      })
    );
  });
});
