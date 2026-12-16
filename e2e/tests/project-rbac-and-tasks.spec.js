import { expect, test } from "@playwright/test";

const CONTROL_URL = "http://127.0.0.1:8101";

async function registerUserThroughUi(page, { fullName, username, email, password }) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Full name").fill(fullName);
  await page.getByLabel("Username (lowercase)").fill(username);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
}

async function loginThroughUi(page, identifier, password) {
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("API connected")).toBeVisible();
}

test.describe("E2E: Multi-User Project RBAC, Tasks, Attachments, Subtasks, and Cascade Delete", () => {
  const reset = async () => {
    const res = await fetch(`${CONTROL_URL}/reset`, { method: "POST" });
    expect(res.ok).toBe(true);
  };

  test.beforeEach(reset);
  test.afterEach(reset);

  test("admin manages project, file upload, task unassignment, and member completes subtask with RBAC restrictions", async ({
    browser,
  }) => {
    const adminContext = await browser.newContext();
    const memberContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const memberPage = await memberContext.newPage();

    const pageErrors = [];
    adminPage.on("pageerror", (e) => pageErrors.push(e.message));
    memberPage.on("pageerror", (e) => pageErrors.push(e.message));

    // Register member account first, then register and sign in as admin
    await registerUserThroughUi(memberPage, {
      fullName: "Kabir Sen",
      username: "kabir",
      email: "kabir@example.com",
      password: "Password123",
    });

    await registerUserThroughUi(adminPage, {
      fullName: "Ananya Rao",
      username: "ananya",
      email: "ananya@example.com",
      password: "Password123",
    });
    await loginThroughUi(adminPage, "ananya", "Password123");

    // 1. Admin creates project
    await adminPage.locator(".empty-state").getByRole("button", { name: "Create project" }).click();
    await adminPage.getByLabel("Project name").fill("E2E Platform");
    await adminPage.getByLabel("Description").fill("Cross-browser verification");
    await adminPage.locator(".modal-footer button[type='submit']").click();

    await expect(adminPage.getByRole("heading", { name: "E2E Platform" })).toBeVisible();

    // 2. Invite Kabir as Member
    await adminPage.getByRole("tab", { name: /Members/ }).click();
    await adminPage.getByRole("button", { name: /Add member/ }).click();
    await adminPage.getByLabel("User email address").fill("kabir@example.com");
    await adminPage.getByLabel("Project role").selectOption("member");
    await adminPage.locator(".modal-footer button[type='submit']").click();
    await expect(adminPage.getByRole("cell", { name: "kabir@example.com" })).toBeVisible();

    // 3. Admin publishes a project note
    await adminPage.getByRole("tab", { name: /Notes/ }).click();
    await adminPage.getByRole("button", { name: /New note/ }).click();
    await adminPage.getByLabel("Note content").fill("Always verify uploads and RBAC.");
    await adminPage.getByRole("button", { name: "Publish note" }).click();
    await expect(adminPage.getByText("Always verify uploads and RBAC.")).toBeVisible();

    // 4. Admin creates a task assigned to Kabir with a real file attachment
    await adminPage.getByRole("tab", { name: /Tasks/ }).click();
    await adminPage.getByRole("button", { name: /New task/ }).click();
    await adminPage.getByLabel("Title").fill("Audit upload pipeline");
    await adminPage.getByLabel("Description").fill("Verify Express static serving");
    await adminPage.getByLabel("Assignee").selectOption({ label: "Kabir Sen" });
    await adminPage.locator("#task-files").setInputFiles({
      name: "checklist.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("E2E attachment payload"),
    });
    await adminPage
      .getByRole("dialog")
      .getByRole("button", { name: "Create task" })
      .click();

    await expect(adminPage.getByText("Audit upload pipeline")).toBeVisible();

    // 5. Open TaskDetailDrawer -> verify attachment downloads 200 OK, add subtask, and test unassign (assignedTo: "")
    await adminPage.getByText("Audit upload pipeline").click();
    const drawer = adminPage.locator(".drawer-panel");
    await expect(drawer.getByText("checklist.txt")).toBeVisible();

    const attachmentHref = await drawer
      .getByRole("link", { name: /Open/ })
      .getAttribute("href");
    expect(attachmentHref).toContain("/images/");
    const fileResponse = await adminPage.request.get(attachmentHref);
    expect(fileResponse.status()).toBe(200);
    expect(await fileResponse.text()).toBe("E2E attachment payload");

    await drawer.getByPlaceholder("Add a subtask...").fill("Check member toggle");
    await drawer.getByRole("button", { name: "Add" }).click();
    await expect(drawer.getByText("Check member toggle")).toBeVisible();

    // Unassign task and save -> exercises the fixed updateTaskValidator empty assignedTo bug fix
    await drawer.getByLabel("Assignee").selectOption("");
    await drawer.getByLabel("Status").selectOption("in_progress");
    await drawer.getByRole("button", { name: "Save task changes" }).click();
    await expect(adminPage.getByText("Task updated")).toBeVisible();
    await expect(drawer).toBeHidden();
    await expect(
      adminPage
        .locator(".kanban-col", { hasText: "In Progress" })
        .getByText("Audit upload pipeline")
    ).toBeVisible();

    // 6. Member logs in -> sees project, note, task, toggles subtask, cannot access Settings/Create controls
    await loginThroughUi(memberPage, "kabir", "Password123");
    await expect(memberPage.getByRole("heading", { name: "E2E Platform" })).toBeVisible();
    await expect(memberPage.getByRole("tab", { name: /Settings/ })).toHaveCount(0);
    await expect(memberPage.getByRole("button", { name: /New task/ })).toHaveCount(0);

    await memberPage.getByRole("tab", { name: /Notes/ }).click();
    await expect(memberPage.getByText("Always verify uploads and RBAC.")).toBeVisible();
    await expect(memberPage.getByRole("button", { name: /New note/ })).toHaveCount(0);

    await memberPage.getByRole("tab", { name: /Tasks/ }).click();
    await memberPage.getByText("Audit upload pipeline").click();
    const memberDrawer = memberPage.locator(".drawer-panel");
    await expect(memberDrawer.getByText("Unassigned")).toBeVisible();
    await expect(memberDrawer.getByPlaceholder("Add a subtask...")).toHaveCount(0);

    const checkbox = memberDrawer.locator('input[type="checkbox"]');
    await checkbox.click();
    await expect(memberDrawer.getByText("1/1 done")).toBeVisible();

    // Verify subtask completion persisted in MongoDB across page reload
    await memberPage.reload();
    await memberPage.getByText("Audit upload pipeline").click();
    await expect(memberPage.locator(".drawer-panel").getByText("1/1 done")).toBeVisible();

    // 7. Admin deletes entire project via Settings UI
    await adminPage.getByRole("tab", { name: /Settings/ }).click();
    await adminPage.getByRole("button", { name: "Delete project" }).click();
    await adminPage.getByRole("button", { name: "Confirm delete" }).click();
    await expect(adminPage.getByText("Welcome to Project Camp")).toBeVisible();

    expect(pageErrors).toEqual([]);
    await adminContext.close();
    await memberContext.close();
  });
});
