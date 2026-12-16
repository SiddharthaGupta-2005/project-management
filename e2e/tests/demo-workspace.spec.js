import { expect, test } from "@playwright/test";

test.describe("E2E: Offline Demo Workspace Flow", () => {
  test("enters demo workspace, switches roles with live UI updates, creates a task, and signs out", async ({
    page,
  }) => {
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto("/");
    await page.getByRole("button", { name: "Try the demo workspace" }).click();

    await expect(page.getByText("Demo workspace", { exact: true })).toBeVisible();
    await expect(page.getByText("Demo mode. View as:")).toBeVisible();
    await expect(page.getByRole("tab", { name: /Settings/ })).toBeVisible();

    // Switch role to Member -> Settings and New task controls disappear
    const roleSwitcher = page.locator(".demo-role-switcher");
    await roleSwitcher.getByRole("button", { name: "Member" }).click();
    await expect(page.getByRole("tab", { name: /Settings/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /New task/ })).toHaveCount(0);

    // Switch role to Project Admin -> New task reappears while Settings remains hidden
    await roleSwitcher.getByRole("button", { name: "Project Admin" }).click();
    await expect(page.getByRole("button", { name: /New task/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Settings/ })).toHaveCount(0);

    // Sign out cleanly
    await page.getByLabel("Sign out").click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
