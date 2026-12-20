import { expect, test } from "@playwright/test";

const CONTROL_URL = "http://127.0.0.1:8101";

async function registerAndVerifyUser(page, { fullName, username, email, password }) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Full name").fill(fullName);
  await page.getByLabel("Username (lowercase)").fill(username);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  const res = await fetch(`${CONTROL_URL}/emails`);
  expect(res.ok).toBe(true);
  const { messages } = await res.json();
  const matching = [...messages]
    .reverse()
    .find(
      (m) =>
        (Array.isArray(m.to) && m.to.some((addr) => addr.includes(email))) ||
        m.decoded?.includes(email)
    );
  expect(matching).toBeDefined();
  const verifyMatch = matching.decoded.match(
    /http:\/\/localhost:5174\/verify-email\/[a-f0-9]{40}/
  );
  expect(verifyMatch).not.toBeNull();

  await page.goto(verifyMatch[0]);
  await expect(
    page.getByText("Your email is verified. You can sign in now.")
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue to sign in" }).click();
}

async function loginThroughUi(page, identifier, password) {
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("API connected")).toBeVisible();
}

test.describe("E2E: Jira Software Core Workflows (Backlog, Sprint, Board DnD, @mention Notifications, Reports, Timeline, JQL)", () => {
  const reset = async () => {
    const res = await fetch(`${CONTROL_URL}/reset`, { method: "POST" });
    expect(res.ok).toBe(true);
  };

  test.beforeEach(reset);
  test.afterEach(reset);

  test("executes full Scrum lifecycle, Board DnD, @mention notification delivery, Reports/Timeline, and JQL search", async ({
    browser,
  }) => {
    test.setTimeout(90000);
    const adminContext = await browser.newContext();
    const memberContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const memberPage = await memberContext.newPage();

    const pageErrors = [];
    adminPage.on("pageerror", (e) => pageErrors.push(e.message));
    memberPage.on("pageerror", (e) => pageErrors.push(e.message));

    // Register & verify both users
    await registerAndVerifyUser(memberPage, {
      fullName: "Kabir Sen",
      username: "kabir",
      email: "kabir@example.com",
      password: "Password123",
    });
    await registerAndVerifyUser(adminPage, {
      fullName: "Ananya Rao",
      username: "ananya",
      email: "ananya@example.com",
      password: "Password123",
    });
    await loginThroughUi(adminPage, "ananya", "Password123");

    // 1. Create Scrum project and invite Kabir
    await adminPage
      .locator(".empty-state")
      .getByRole("button", { name: "Create project" })
      .click();
    await adminPage.getByLabel("Project name").fill("Jira Core App");
    await adminPage.getByLabel("Description").fill("Scrum workflow E2E");
    await adminPage.locator(".modal-footer button[type='submit']").click();
    await expect(
      adminPage.getByRole("heading", { name: "Jira Core App" })
    ).toBeVisible();

    await adminPage.getByRole("tab", { name: /Members/ }).click();
    await adminPage.getByRole("button", { name: /Add member/ }).click();
    await adminPage.getByLabel("User email address").fill("kabir@example.com");
    await adminPage.getByLabel("Project role").selectOption("member");
    await adminPage.locator(".modal-footer button[type='submit']").click();
    await expect(
      adminPage.getByRole("cell", { name: "kabir@example.com" })
    ).toBeVisible();

    // 2. Create an Epic with dates for Timeline view
    await adminPage.getByRole("tab", { name: /Tasks/ }).click();
    await adminPage.getByRole("button", { name: /New task/ }).click();
    await adminPage.getByRole("dialog").getByLabel("Title").fill("Q1 Security Epic");
    await adminPage.getByRole("dialog").getByLabel("Issue Type").selectOption("epic");
    await adminPage
      .getByRole("dialog")
      .getByRole("button", { name: "Create task" })
      .click();
    await expect(adminPage.getByText("Q1 Security Epic")).toBeVisible();

    // 3. Scrum Backlog -> Inline create issue -> Create Sprint -> Move issue to Sprint -> Start Sprint
    await adminPage.getByRole("tab", { name: /Backlog/ }).click();
    await adminPage
      .getByPlaceholder("+ Create issue in Backlog...")
      .fill("Implement OAuth login");
    await adminPage
      .locator(".backlog-inline-create")
      .getByRole("button", { name: "Create" })
      .click();
    await expect(adminPage.getByText("Implement OAuth login")).toBeVisible();

    await adminPage.getByRole("button", { name: /Create sprint/ }).click();
    await expect(
      adminPage.locator(".backlog-bucket-header strong", { hasText: "Sprint 1" })
    ).toBeVisible();

    // Move issue into Sprint 1 via quick-move select and wait for update + refresh
    const sprintMoveSelect = adminPage
      .locator(".backlog-issue-row", { hasText: "Implement OAuth login" })
      .locator("select.board-move-select");
    await Promise.all([
      adminPage.waitForResponse(
        (res) =>
          res.request().method() === "PUT" &&
          /\/api\/v1\/tasks\/[^/]+\/t\/[^/]+$/.test(res.url()) &&
          res.status() === 200
      ),
      sprintMoveSelect.selectOption({ label: "Sprint 1" }),
    ]);
    await expect(
      adminPage
        .locator(".backlog-bucket", { hasText: "Sprint 1" })
        .getByText("Implement OAuth login")
    ).toBeVisible();

    // Start Sprint 1
    await adminPage.getByRole("button", { name: "Start sprint" }).click();
    await expect(
      adminPage.getByRole("dialog").getByRole("button", { name: "Start sprint" })
    ).toBeVisible();
    await adminPage
      .getByRole("dialog")
      .getByRole("button", { name: "Start sprint" })
      .click();
    await expect(adminPage.getByText("Active", { exact: true })).toBeVisible();

    // 4. Board Drag-and-Drop status move (To Do -> In Progress) + reload persistence
    await adminPage.getByRole("tab", { name: /Tasks/ }).click();
    const issueCard = adminPage.locator("article", {
      hasText: "Implement OAuth login",
    });
    const inProgressCol = adminPage.locator('.kanban-col[data-column-id="in_progress"]');
    await expect(issueCard).toBeVisible();
    await issueCard.dragTo(inProgressCol);
    await expect(
      inProgressCol.getByText("Implement OAuth login")
    ).toBeVisible();

    await adminPage.reload();
    await expect(
      adminPage
        .locator('.kanban-col[data-column-id="in_progress"]')
        .getByText("Implement OAuth login")
    ).toBeVisible();

    // 5. @mention comment -> Notification delivery to Kabir -> deep-link open
    await adminPage
      .locator('.kanban-col[data-column-id="in_progress"]')
      .getByText("Implement OAuth login")
      .click();
    const adminDrawer = adminPage.locator(".drawer-panel");
    await adminDrawer
      .getByPlaceholder("Add a comment... Use @username to mention teammates")
      .fill("@kabir please review the OAuth flow");
    await adminDrawer.getByRole("button", { name: "Comment" }).click();
    await expect(
      adminDrawer.getByText("@kabir please review the OAuth flow")
    ).toBeVisible();

    // Kabir logs in and checks Notifications popover
    await loginThroughUi(memberPage, "kabir", "Password123");
    const notifBtn = memberPage.getByRole("button", { name: "Notifications" });
    await expect(notifBtn).toBeVisible();
    await notifBtn.click();

    const notifDialog = memberPage.getByRole("dialog", {
      name: "Notifications",
    });
    await expect(notifDialog).toBeVisible();
    await expect(notifDialog.getByText(/mentioned/i)).toBeVisible();
    await notifDialog.locator(".notification-item").first().click();

    // Deep-link navigates and opens the issue drawer
    await expect(memberPage.locator(".drawer-panel")).toBeVisible();
    await expect(
      memberPage.locator(".drawer-panel").getByText("@kabir please review the OAuth flow")
    ).toBeVisible();

    // 6. Move issue to Done and Complete Sprint
    if ((await adminDrawer.count()) === 0) {
      await adminPage
        .locator('.kanban-col[data-column-id="in_progress"]')
        .getByText("Implement OAuth login")
        .click();
    }
    await adminDrawer.getByLabel("Status").selectOption("done");
    await adminDrawer.getByRole("button", { name: "Save task changes" }).click();
    await expect(adminPage.getByText("Task updated")).toBeVisible();

    await adminPage.getByRole("tab", { name: /Backlog/ }).click();
    await adminPage.getByRole("button", { name: "Complete sprint" }).click();
    await adminPage
      .getByRole("dialog")
      .getByRole("button", { name: "Complete sprint" })
      .click();
    await expect(adminPage.getByRole("button", { name: "Complete sprint" })).toHaveCount(0);

    // 7. Reports & Timeline tabs
    await adminPage.getByRole("tab", { name: /Reports/ }).click();
    await expect(
      adminPage.getByRole("heading", { name: "Sprint Burndown" })
    ).toBeVisible();
    await expect(
      adminPage.getByRole("heading", { name: "Sprint Velocity" })
    ).toBeVisible();
    await expect(adminPage.locator(".velocity-col", { hasText: "Sprint 1" })).toBeVisible();

    await adminPage.getByRole("tab", { name: /Timeline/ }).click();
    await expect(
      adminPage.getByRole("group", { name: "Timeline zoom" })
    ).toBeVisible();
    await expect(adminPage.getByText("Q1 Security Epic")).toBeVisible();

    // 8. Global Search with JQL
    await adminPage.getByRole("button", { name: /Search Issues/ }).click();
    await adminPage.getByRole("button", { name: "JQL" }).click();
    await adminPage.getByLabel("Global JQL query").fill("status = done");
    await adminPage.getByRole("button", { name: "Run JQL" }).click();
    await expect(adminPage.getByText("Implement OAuth login")).toBeVisible();

    expect(pageErrors).toEqual([]);
    await adminContext.close();
    await memberContext.close();
  });
});
