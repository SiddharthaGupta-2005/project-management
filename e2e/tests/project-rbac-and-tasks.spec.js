import { expect, test } from "@playwright/test";

const CONTROL_URL = "http://127.0.0.1:8101";
const BACKEND_URL = "http://127.0.0.1:8100";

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

async function verifyUserEmailViaHarness(page, email) {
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
    test.setTimeout(90000);
    const adminContext = await browser.newContext();
    const memberContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const memberPage = await memberContext.newPage();

    const pageErrors = [];
    adminPage.on("pageerror", (e) => pageErrors.push(e.message));
    memberPage.on("pageerror", (e) => pageErrors.push(e.message));

    // Register and verify member & admin accounts via SMTP harness before signing in
    await registerUserThroughUi(memberPage, {
      fullName: "Kabir Sen",
      username: "kabir",
      email: "kabir@example.com",
      password: "Password123",
    });
    await verifyUserEmailViaHarness(memberPage, "kabir@example.com");

    await registerUserThroughUi(adminPage, {
      fullName: "Ananya Rao",
      username: "ananya",
      email: "ananya@example.com",
      password: "Password123",
    });
    await verifyUserEmailViaHarness(adminPage, "ananya@example.com");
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

    // 5. Open TaskDetailDrawer -> verify authenticated Open attachment flow (200 OK, 401 unauth, 404 /images/), add subtask, and test unassign
    await adminPage.getByText("Audit upload pipeline").click();
    const drawer = adminPage.locator(".drawer-panel");
    await expect(drawer.getByText("checklist.txt")).toBeVisible();

    const [attachmentResponse] = await Promise.all([
      adminPage.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          /\/api\/v1\/tasks\/[^/]+\/attachments\/[^/]+$/.test(res.url())
      ),
      drawer.getByRole("button", { name: /Open/ }).click(),
    ]);
    expect(attachmentResponse.status()).toBe(200);
    expect(await attachmentResponse.text()).toBe("E2E attachment payload");

    const attachmentUrl = attachmentResponse.url();
    const filename = decodeURIComponent(attachmentUrl.split("/attachments/").pop());
    const unauthAttachmentRes = await fetch(attachmentUrl);
    expect(unauthAttachmentRes.status).toBe(401);

    const legacyStaticRes = await fetch(`${BACKEND_URL}/images/${filename}`);
    expect(legacyStaticRes.status).toBe(404);

    await drawer.getByPlaceholder("Add a subtask...").fill("Check member toggle");
    await drawer.getByRole("button", { name: "Add", exact: true }).click();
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

    // 6. Member logs in -> contributor RBAC: can create/edit/transition issues, add subtasks & comments;
    //    cannot access Settings, Notes create, Sprint management, or DELETE issue (403 / hidden)
    await loginThroughUi(memberPage, "kabir", "Password123");
    await expect(memberPage.getByRole("heading", { name: "E2E Platform" })).toBeVisible();
    await expect(memberPage.getByRole("tab", { name: /Settings/ })).toHaveCount(0);
    await expect(memberPage.getByRole("button", { name: /New task/ })).toBeVisible();

    await memberPage.getByRole("tab", { name: /Notes/ }).click();
    await expect(memberPage.getByText("Always verify uploads and RBAC.")).toBeVisible();
    await expect(memberPage.getByRole("button", { name: /New note/ })).toHaveCount(0);

    await memberPage.getByRole("tab", { name: /Backlog/ }).click();
    await expect(memberPage.getByRole("button", { name: /Create sprint/ })).toHaveCount(0);

    await memberPage.getByRole("tab", { name: /Tasks/ }).click();

    // Member creates a new issue
    await memberPage.getByRole("button", { name: /New task/ }).click();
    await memberPage.getByLabel("Title").fill("Member contributor issue");
    await memberPage
      .getByRole("dialog")
      .getByRole("button", { name: "Create task" })
      .click();
    await expect(memberPage.getByText("Member contributor issue")).toBeVisible();

    // Member opens admin's task, toggles subtask, adds comment, transitions status, and verifies Delete task is hidden
    await memberPage.getByText("Audit upload pipeline").click();
    const memberDrawer = memberPage.locator(".drawer-panel");
    await expect(memberDrawer.getByLabel("Assignee")).toHaveValue("");
    await expect(memberDrawer.getByRole("button", { name: "Delete task" })).toHaveCount(0);

    const checkbox = memberDrawer.locator('input[type="checkbox"]');
    await checkbox.click();
    await expect(memberDrawer.getByText("1/1 done")).toBeVisible();

    await memberDrawer
      .getByPlaceholder("Add a comment... Use @username to mention teammates")
      .fill("Contributor comment from Kabir");
    await memberDrawer.getByRole("button", { name: "Comment" }).click();
    await expect(memberPage.getByText("Comment posted")).toBeVisible();

    // Re-open drawer if project refresh closed it, then transition status to done
    if ((await memberDrawer.count()) === 0) {
      await memberPage.getByText("Audit upload pipeline").click();
    }
    await expect(memberDrawer.getByText("Contributor comment from Kabir")).toBeVisible();
    await memberDrawer.getByLabel("Status").selectOption("done");
    await memberDrawer.getByRole("button", { name: "Save task changes" }).click();
    await expect(memberPage.getByText("Task updated")).toBeVisible();

    // Verify subtask completion and status transition persisted in MongoDB across page reload
    await memberPage.reload();
    await memberPage.getByText("Audit upload pipeline").click();
    await expect(memberPage.locator(".drawer-panel").getByText("1/1 done")).toBeVisible();
    await expect(memberPage.locator(".drawer-panel").getByLabel("Status")).toHaveValue("done");

    // Verify backend RBAC returns 403 for member on DELETE task, POST sprint, and PATCH project settings
    const pidMatch = attachmentUrl.match(/\/api\/v1\/tasks\/([^/]+)\/attachments\//);
    const pid = pidMatch?.[1];
    expect(pid).toBeTruthy();

    const forbiddenStatuses = await memberPage.evaluate(async ({ apiBase, projectId }) => {
      const tasksRes = await fetch(`${apiBase}/tasks/${projectId}`, { credentials: "include" });
      const tasksJson = await tasksRes.json();
      const firstTaskId = (tasksJson?.data?.tasks || tasksJson?.data || [])[0]?._id;

      const [delTaskRes, createSprintRes, updateProjRes] = await Promise.all([
        fetch(`${apiBase}/tasks/${projectId}/t/${firstTaskId}`, {
          method: "DELETE",
          credentials: "include",
        }),
        fetch(`${apiBase}/sprints/${projectId}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Unauthorized Sprint" }),
        }),
        fetch(`${apiBase}/projects/${projectId}`, {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Hijacked" }),
        }),
      ]);

      return {
        firstTaskId,
        deleteTask: delTaskRes.status,
        createSprint: createSprintRes.status,
        updateProject: updateProjRes.status,
      };
    }, { apiBase: "http://localhost:8100/api/v1", projectId: pid });

    expect(forbiddenStatuses.firstTaskId).toBeTruthy();
    expect(forbiddenStatuses.deleteTask).toBe(403);
    expect(forbiddenStatuses.createSprint).toBe(403);
    expect(forbiddenStatuses.updateProject).toBe(403);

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
