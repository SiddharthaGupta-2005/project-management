import { expect, test } from "@playwright/test";

test.describe("E2E: Offline Demo Workspace Jira Flow", () => {
  test("enters demo workspace, verifies contributor RBAC across roles, explores Scrum/Kanban/Timeline/Reports/JQL, and signs out", async ({
    page,
  }) => {
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto("/");
    await page.getByRole("button", { name: "Try the demo workspace" }).click();

    await expect(page.getByText("Demo workspace", { exact: true })).toBeVisible();
    await expect(page.getByText("Demo mode. View as:")).toBeVisible();
    await expect(page.getByRole("tab", { name: /Settings/ })).toBeVisible();

    // Scrum project ("Core Platform v2") shows Backlog, Timeline, Reports tabs
    await expect(page.getByRole("heading", { name: "Core Platform v2" })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Backlog/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Timeline/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Reports/ })).toBeVisible();

    // Switch role to Member -> Settings hidden, New task remains visible (contributor RBAC), Sprint controls hidden
    const roleSwitcher = page.locator(".demo-role-switcher");
    await roleSwitcher.getByRole("button", { name: "Member" }).click();
    await expect(page.getByRole("tab", { name: /Settings/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /New task/ })).toBeVisible();

    await page.getByRole("tab", { name: /Backlog/ }).click();
    await expect(page.getByRole("button", { name: /Create sprint/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Complete sprint/ })).toHaveCount(0);

    // Switch role to Project Admin -> Sprint controls reappear while Settings remains hidden
    await roleSwitcher.getByRole("button", { name: "Project Admin" }).click();
    await expect(page.getByRole("button", { name: /Create sprint/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Settings/ })).toHaveCount(0);

    // Switch back to Admin -> Settings reappears
    await roleSwitcher.getByRole("button", { name: "Admin", exact: true }).click();
    await expect(page.getByRole("tab", { name: /Settings/ })).toBeVisible();

    // Timeline tab shows Epic ("Auth & RBAC Hardening")
    await page.getByRole("tab", { name: /Timeline/ }).click();
    await expect(page.getByText("Auth & RBAC Hardening")).toBeVisible();

    // Reports tab shows Sprint Burndown & Sprint Velocity
    await page.getByRole("tab", { name: /Reports/ }).click();
    await expect(page.getByRole("heading", { name: "Sprint Burndown" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sprint Velocity" })).toBeVisible();

    // Global Search with JQL mode
    await page.getByRole("button", { name: /Search Issues/ }).click();
    await page.getByRole("button", { name: "JQL" }).click();
    await page.getByLabel("Global JQL query").fill("key = CORE-2");
    await page.getByRole("button", { name: "Run JQL" }).click();
    await expect(page.getByText("Implement refresh token rotation on auth routes")).toBeVisible();

    // Switch to Kanban project ("Design System Refresh") -> Backlog tab is omitted
    await page.getByRole("button", { name: /Design System Refresh/ }).click();
    await expect(page.getByRole("heading", { name: "Design System Refresh" })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Backlog/ })).toHaveCount(0);

    // Sign out cleanly
    await page.getByLabel("Sign out").click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
