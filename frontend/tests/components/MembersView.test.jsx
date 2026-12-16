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

import { MembersView } from "../../src/components/MembersView.jsx";

const membersList = [
  {
    user: {
      _id: "u1",
      username: "ananya",
      fullName: "Ananya Rao",
      email: "ananya@test.com",
    },
    role: "admin",
    createdAt: "2026-12-10T12:00:00.000Z",
  },
  {
    user: {
      _id: "u2",
      username: "kabir",
      fullName: "Kabir Sen",
      email: "kabir@test.com",
    },
    role: "member",
    createdAt: "2026-12-11T12:00:00.000Z",
  },
];

describe("MembersView", () => {
  let api;
  let notifyMock;
  let onRefreshMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    onRefreshMock = vi.fn();
    api = {
      addMember: vi.fn().mockResolvedValue({ data: {} }),
      updateMemberRole: vi.fn().mockResolvedValue({ data: {} }),
      removeMember: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({
      api,
      notify: notifyMock,
      user: { _id: "u1" },
    });
  });

  it("renders members list, hides management controls on self, and lets admin invite, change role, and remove", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm");

    render(
      <MembersView
        projectId="p1"
        role="admin"
        members={membersList}
        onRefresh={onRefreshMock}
      />
    );

    expect(
      screen.getByText("2 team members with access to this project.")
    ).toBeInTheDocument();
    expect(screen.getByText("(You)")).toBeInTheDocument();

    // Only 1 role dropdown & 1 remove button (for Kabir, not self Ananya)
    const roleSelects = screen.getAllByRole("combobox");
    expect(roleSelects).toHaveLength(1);
    expect(screen.getAllByTitle("Remove member")).toHaveLength(1);

    // Update role
    await user.selectOptions(roleSelects[0], "project_admin");
    expect(api.updateMemberRole).toHaveBeenCalledWith("p1", "u2", {
      newRole: "project_admin",
    });
    expect(notifyMock).toHaveBeenCalledWith("Member role updated", "success");

    // Remove member cancel then confirm
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByTitle("Remove member"));
    expect(api.removeMember).not.toHaveBeenCalled();

    confirmSpy.mockReturnValueOnce(true);
    await user.click(screen.getByTitle("Remove member"));
    await waitFor(() =>
      expect(api.removeMember).toHaveBeenCalledWith("p1", "u2")
    );
    expect(notifyMock).toHaveBeenCalledWith("Member removed");

    // Invite modal flow
    await user.click(screen.getByRole("button", { name: /Add member/ }));
    await user.type(
      screen.getByLabelText("User email address"),
      "  meera@test.com "
    );
    await user.selectOptions(
      screen.getByLabelText("Project role"),
      "project_admin"
    );
    await user.click(screen.getByRole("dialog").querySelector('button[type="submit"]'));

    expect(api.addMember).toHaveBeenCalledWith("p1", {
      email: "meera@test.com",
      role: "project_admin",
    });
    expect(notifyMock).toHaveBeenCalledWith(
      "Member added to project",
      "success"
    );
  });

  it("hides Add member button and action controls for project_admin and member roles", () => {
    render(
      <MembersView
        projectId="p1"
        role="project_admin"
        members={[membersList[0]]}
        onRefresh={onRefreshMock}
      />
    );

    expect(
      screen.getByText("1 team member with access to this project.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Add member/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Remove member")).not.toBeInTheDocument();
  });

  it("notifies errors when invite or role update fails", async () => {
    const user = userEvent.setup();
    api.updateMemberRole.mockRejectedValueOnce(new Error("Invalid role"));
    api.addMember.mockRejectedValueOnce(new Error("User not found"));

    render(
      <MembersView
        projectId="p1"
        role="admin"
        members={membersList}
        onRefresh={onRefreshMock}
      />
    );

    await user.selectOptions(screen.getByRole("combobox"), "admin");
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("Invalid role", "error")
    );

    await user.click(screen.getByRole("button", { name: /Add member/ }));
    await user.type(screen.getByLabelText("User email address"), "x@test.com");
    await user.click(
      screen.getByRole("dialog").querySelector('button[type="submit"]')
    );
    await waitFor(() =>
      expect(notifyMock).toHaveBeenCalledWith("User not found", "error")
    );
  });
});
