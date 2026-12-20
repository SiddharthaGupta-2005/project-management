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

import { Sidebar } from "../../src/components/Sidebar.jsx";
import { Modal } from "../../src/components/Modal.jsx";
import { ThemePicker } from "../../src/components/ThemePicker.jsx";
import { AccountModal } from "../../src/components/AccountModal.jsx";
import { ToastStack } from "../../src/components/Toast.jsx";
import { THEMES, applyAccent } from "../../src/utils/theme.js";

describe("Sidebar, Modal, ThemePicker, AccountModal, and ToastStack", () => {
  let api;
  let notifyMock;
  let logoutMock;
  let clearLocalSessionMock;
  let dismissToastMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    logoutMock = vi.fn();
    clearLocalSessionMock = vi.fn();
    dismissToastMock = vi.fn();
    api = {
      changePassword: vi.fn().mockResolvedValue({ data: {} }),
      resendVerification: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({
      user: {
        _id: "u1",
        username: "ananya",
        fullName: "Ananya Rao",
        email: "ananya@test.com",
        isEmailVerified: false,
      },
      isDemo: false,
      api,
      notify: notifyMock,
      logout: logoutMock,
      clearLocalSession: clearLocalSessionMock,
      toasts: [],
      dismissToast: dismissToastMock,
    });
  });

  describe("Sidebar", () => {
    it("renders empty state, projects, health states, and user actions", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const onNew = vi.fn();
      const onAccount = vi.fn();

      const { rerender } = render(
        <Sidebar
          projects={[]}
          selectedProjectId={null}
          onSelectProject={onSelect}
          onNewProject={onNew}
          onOpenAccount={onAccount}
          apiHealth="offline"
        />
      );

      expect(
        screen.getByText("No projects yet. Create one to get started.")
      ).toBeInTheDocument();
      expect(screen.getByText("API unreachable")).toBeInTheDocument();

      rerender(
        <Sidebar
          projects={[
            { project: { _id: "p1", name: "Core API", members: 4 } },
            { project: { _id: "p2", name: "Web UI", members: 2 } },
          ]}
          selectedProjectId="p1"
          onSelectProject={onSelect}
          onNewProject={onNew}
          onOpenAccount={onAccount}
          apiHealth="ok"
        />
      );

      expect(screen.getByText("API connected")).toBeInTheDocument();
      expect(screen.getByText("Core API").closest("button")).toHaveClass(
        "active"
      );

      await user.click(screen.getByText("Web UI"));
      expect(onSelect).toHaveBeenCalledWith("p2");

      await user.click(screen.getByLabelText("Create project"));
      expect(onNew).toHaveBeenCalledTimes(1);

      await user.click(screen.getByTitle("Account settings"));
      expect(onAccount).toHaveBeenCalledTimes(1);

      await user.click(screen.getByLabelText("Sign out"));
      expect(logoutMock).toHaveBeenCalledTimes(1);
    });

    it("shows Demo workspace health pill in demo mode", () => {
      mockUseAuth.mockReturnValue({
        user: { username: "ananya", email: "a@demo.dev" },
        isDemo: true,
        logout: logoutMock,
      });

      render(
        <Sidebar
          projects={[]}
          selectedProjectId={null}
          onSelectProject={vi.fn()}
          onNewProject={vi.fn()}
          onOpenAccount={vi.fn()}
          apiHealth="offline"
        />
      );

      expect(screen.getByText("Demo workspace")).toBeInTheDocument();
    });
  });

  describe("Modal", () => {
    it("closes on Escape, close button, and backdrop click without closing on inner content clicks", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();

      const { container } = render(
        <Modal title="Test Dialog" onClose={onClose} footer={<span>Footer</span>}>
          <p>Inside Modal</p>
        </Modal>
      );

      await user.click(screen.getByText("Inside Modal"));
      expect(onClose).not.toHaveBeenCalled();

      await user.click(screen.getByLabelText("Close modal"));
      expect(onClose).toHaveBeenCalledTimes(1);

      await user.click(container.querySelector(".modal-backdrop"));
      expect(onClose).toHaveBeenCalledTimes(2);

      await user.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalledTimes(3);
    });
  });

  describe("ThemePicker", () => {
    it("synchronizes accent selection across multiple mounted pickers", async () => {
      const user = userEvent.setup();
      applyAccent(THEMES[0][1]);

      render(
        <>
          <ThemePicker />
          <ThemePicker />
        </>
      );

      const emeraldRadios = screen.getAllByRole("radio", { name: "Emerald" });
      await user.click(emeraldRadios[0]);

      const emeraldHex = THEMES.find(([n]) => n === "Emerald")[1];
      expect(localStorage.getItem("project-camp-accent")).toBe(emeraldHex);
      expect(emeraldRadios[0]).toBeChecked();
      expect(emeraldRadios[1]).toBeChecked();
    });
  });

  describe("AccountModal", () => {
    it("allows unverified users to resend verification and change password", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();

      render(<AccountModal onClose={onClose} />);

      expect(screen.getByText("Unverified")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Resend link" }));
      expect(api.resendVerification).toHaveBeenCalledTimes(1);
      expect(notifyMock).toHaveBeenCalledWith(
        "Verification email sent",
        "success"
      );

      await user.type(screen.getByLabelText("Current password"), "oldPass123");
      await user.type(screen.getByLabelText("New password"), "newPass123");
      await user.click(screen.getByRole("button", { name: "Update password" }));

      expect(api.changePassword).toHaveBeenCalledWith({
        oldPassword: "oldPass123",
        newPassword: "newPass123",
      });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(clearLocalSessionMock).toHaveBeenCalledWith(
        "Password updated. Please sign in with your new password.",
        "success"
      );
      expect(screen.getByLabelText("Current password")).toHaveValue("");
      expect(screen.getByLabelText("New password")).toHaveValue("");
    });

    it("hides verification banner when verified and surfaces API errors", async () => {
      const user = userEvent.setup();
      api.changePassword.mockRejectedValueOnce(
        new Error("Old password is incorrect")
      );
      mockUseAuth.mockReturnValue({
        user: {
          username: "ananya",
          email: "ananya@test.com",
          isEmailVerified: true,
        },
        api,
        notify: notifyMock,
      });

      render(<AccountModal onClose={vi.fn()} />);

      expect(screen.getByText("Verified")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Resend link" })
      ).not.toBeInTheDocument();

      await user.type(screen.getByLabelText("Current password"), "wrong");
      await user.type(screen.getByLabelText("New password"), "newPass123");
      await user.click(screen.getByRole("button", { name: "Update password" }));

      await waitFor(() =>
        expect(notifyMock).toHaveBeenCalledWith(
          "Old password is incorrect",
          "error"
        )
      );
    });
  });

  describe("ToastStack", () => {
    it("renders nothing when empty and dismisses toast on button click", async () => {
      const user = userEvent.setup();
      const { container, rerender } = render(<ToastStack />);
      expect(container).toBeEmptyDOMElement();

      mockUseAuth.mockReturnValue({
        toasts: [{ id: "toast-1", message: "Project updated", type: "success" }],
        dismissToast: dismissToastMock,
      });

      rerender(<ToastStack />);
      expect(screen.getByText("Project updated")).toBeInTheDocument();
      await user.click(screen.getByLabelText("Dismiss"));
      expect(dismissToastMock).toHaveBeenCalledWith("toast-1");
    });
  });
});
