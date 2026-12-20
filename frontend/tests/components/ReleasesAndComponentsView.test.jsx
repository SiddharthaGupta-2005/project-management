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

import { ReleasesView } from "../../src/components/ReleasesView.jsx";
import { ComponentsView } from "../../src/components/ComponentsView.jsx";

describe("ReleasesView and ComponentsView", () => {
  let api;
  let notifyMock;
  let onRefreshMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onRefreshMock = vi.fn();
    api = {
      createVersion: vi.fn().mockResolvedValue({ data: { _id: "v2" } }),
      releaseVersion: vi.fn().mockResolvedValue({ data: {} }),
      deleteVersion: vi.fn().mockResolvedValue({ data: {} }),
      createComponent: vi.fn().mockResolvedValue({ data: { _id: "c2" } }),
      deleteComponent: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("creates and releases a version in ReleasesView", async () => {
    const user = userEvent.setup();
    render(
      <ReleasesView
        projectId="p1"
        project={{ _id: "p1" }}
        role="project_admin"
        versions={[{ _id: "v1", name: "v1.0.0", status: "unreleased" }]}
        tasks={[{ _id: "t1", title: "Ship it", status: "done", fixVersions: ["v1"] }]}
        onRefresh={onRefreshMock}
        onSelectTask={vi.fn()}
      />
    );

    expect(screen.getByText("v1.0.0 (1)")).toBeInTheDocument();
    expect(screen.getByText("1/1 done")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Create version/ }));
    await user.type(screen.getByLabelText("Version name"), "v1.1.0");
    await user.click(screen.getByRole("button", { name: "Save version" }));
    await waitFor(() =>
      expect(api.createVersion).toHaveBeenCalledWith("p1", {
        name: "v1.1.0",
        description: "",
        startDate: null,
        releaseDate: null,
      })
    );

    await user.click(screen.getByRole("button", { name: "Release" }));
    await user.click(screen.getByRole("button", { name: "Confirm release" }));
    await waitFor(() =>
      expect(api.releaseVersion).toHaveBeenCalledWith("p1", "v1", {
        moveIncompleteToVersionId: null,
      })
    );
  });

  it("creates and deletes a component in ComponentsView", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(
      <ComponentsView
        projectId="p1"
        role="admin"
        components={[
          {
            _id: "c1",
            name: "API",
            description: "Backend routes",
            defaultAssigneeType: "component_lead",
          },
        ]}
        tasks={[{ _id: "t1", components: ["c1"] }]}
        members={[{ user: { _id: "u1", username: "ananya", fullName: "Ananya Rao" } }]}
        onRefresh={onRefreshMock}
      />
    );

    expect(screen.getByText("API")).toBeInTheDocument();
    expect(screen.getByText("Component Lead")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Create component/ }));
    await user.type(screen.getByLabelText("Component name"), "Frontend");
    await user.click(screen.getByRole("button", { name: "Save component" }));
    await waitFor(() =>
      expect(api.createComponent).toHaveBeenCalledWith("p1", {
        name: "Frontend",
        description: "",
        lead: null,
        defaultAssigneeType: "project_default",
      })
    );

    await user.click(screen.getByLabelText("Delete API"));
    await waitFor(() =>
      expect(api.deleteComponent).toHaveBeenCalledWith("p1", "c1")
    );
  });
});
