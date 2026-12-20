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

import { YourWorkView } from "../../src/components/YourWorkView.jsx";
import { NotificationsPopover } from "../../src/components/NotificationsPopover.jsx";

describe("YourWorkView and NotificationsPopover", () => {
  let api;
  let notifyMock;

  beforeEach(() => {
    notifyMock = vi.fn();
    api = {
      getYourWork: vi.fn().mockResolvedValue({
        data: {
          assignedToMe: [
            { _id: "t1", issueKey: "CORE-1", title: "Assigned issue", status: "in_progress" },
          ],
          watching: [
            { _id: "t2", issueKey: "CORE-2", title: "Watched issue", status: "todo" },
          ],
          reportedByMe: [
            { _id: "t3", issueKey: "CORE-3", title: "Reported issue", status: "done" },
          ],
          recentProjects: [
            { _id: "p1", key: "CORE", name: "Core Platform" },
          ],
        },
      }),
      getFilters: vi.fn().mockResolvedValue({
        data: [{ _id: "f1", name: "My Bugs" }],
      }),
      getNotifications: vi.fn().mockResolvedValue({
        data: {
          unreadCount: 1,
          notifications: [
            {
              _id: "n1",
              title: "Kabir mentioned you",
              body: "Check CORE-1",
              project: "p1",
              task: "t1",
              isRead: false,
              createdAt: "2026-12-12T10:00:00.000Z",
            },
          ],
        },
      }),
      markNotificationRead: vi.fn().mockResolvedValue({ data: {} }),
      markAllNotificationsRead: vi.fn().mockResolvedValue({ data: {} }),
    };
    mockUseAuth.mockReturnValue({ api, notify: notifyMock });
  });

  it("renders YourWorkView tabs, recent projects, and saved filters", async () => {
    const user = userEvent.setup();
    const onOpenIssue = vi.fn();
    const onSelectProject = vi.fn();

    render(
      <YourWorkView
        onOpenIssue={onOpenIssue}
        onSelectProject={onSelectProject}
        onOpenFilters={vi.fn()}
      />
    );

    expect(await screen.findByText("Assigned issue")).toBeInTheDocument();
    expect(screen.getByText("Core Platform")).toBeInTheDocument();
    expect(screen.getByText("★ My Bugs")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Watching/ }));
    expect(screen.getByText("Watched issue")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Reported by me/ }));
    expect(screen.getByText("Reported issue")).toBeInTheDocument();

    await user.click(screen.getByText("Core Platform"));
    expect(onSelectProject).toHaveBeenCalledWith("p1");
  });

  it("renders NotificationsPopover unread badge, marks read on click, and marks all read", async () => {
    const user = userEvent.setup();
    const onNav = vi.fn();

    render(<NotificationsPopover onNavigateNotification={onNav} />);

    expect(await screen.findByTestId("notif-unread-badge")).toHaveTextContent("1");

    await user.click(screen.getByRole("button", { name: "Notifications" }));
    expect(screen.getByText("Kabir mentioned you")).toBeInTheDocument();

    await user.click(screen.getByText("Kabir mentioned you"));
    await waitFor(() =>
      expect(api.markNotificationRead).toHaveBeenCalledWith("n1")
    );
    expect(onNav).toHaveBeenCalledTimes(1);

    // Reopen and mark all as read
    api.getNotifications.mockResolvedValueOnce({
      data: {
        unreadCount: 2,
        notifications: [
          { _id: "n2", title: "Status changed", isRead: false, createdAt: "2026-12-12T10:00:00.000Z" },
        ],
      },
    });
    await user.click(screen.getByRole("button", { name: "Notifications" }));
    await user.click(await screen.findByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(api.markAllNotificationsRead).toHaveBeenCalledTimes(1));
  });
});
