import { expect, test } from "@playwright/test";

const CONTROL_URL = "http://127.0.0.1:8101";
const BACKEND_URL = "http://127.0.0.1:8100";

async function resetServerState() {
  const res = await fetch(`${CONTROL_URL}/reset`, { method: "POST" });
  expect(res.ok).toBe(true);
}

async function fetchCapturedEmails() {
  const res = await fetch(`${CONTROL_URL}/emails`);
  expect(res.ok).toBe(true);
  const data = await res.json();
  return data.messages;
}

test.describe("E2E: Auth, SMTP Email Verification, Password Reset, and Theme Persistence", () => {
  test.beforeEach(async () => {
    await resetServerState();
  });

  test.afterEach(async () => {
    await resetServerState();
  });

  test("registers, verifies email via SMTP link, persists theme across reload, and completes forgot/reset password flow", async ({
    page,
  }) => {
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    // 1. Register account
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByLabel("Full name").fill("Ananya Rao");
    await page.getByLabel("Username (lowercase)").fill("ananya");
    await page.getByLabel("Email address").fill("ananya@example.com");
    await page.getByLabel("Password").fill("Password123");
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(
      page.getByText(
        "Account created. Check your email for the verification link, then sign in."
      )
    ).toBeVisible();

    // 1b. Attempting to sign in before verifying email returns 403 resend guidance
    await page.getByLabel("Email or username").fill("ananya");
    await page.getByLabel("Password").fill("Password123");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByText(/Please verify your email address before signing in/)
    ).toBeVisible();

    // 2. Fetch real SMTP verification email and visit verification route
    const emailsAfterReg = await fetchCapturedEmails();
    expect(emailsAfterReg).toHaveLength(1);
    const verifyMatch = emailsAfterReg[0].decoded.match(
      /http:\/\/localhost:5174\/verify-email\/[a-f0-9]{40}/
    );
    expect(verifyMatch).not.toBeNull();

    await page.goto(verifyMatch[0]);
    await expect(
      page.getByText("Your email is verified. You can sign in now.")
    ).toBeVisible();
    await page.getByRole("button", { name: "Continue to sign in" }).click();

    // 3. Sign in -> live backend Workspace loads
    await page.getByLabel("Email or username").fill("ananya");
    await page.getByLabel("Password").fill("Password123");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.getByText("Welcome to Project Camp")).toBeVisible();
    await expect(page.getByText("API connected")).toBeVisible();

    // 4. Open Account Modal -> verified badge + select Emerald theme -> survives reload
    await page.getByTitle("Account settings").click();
    await expect(page.getByText("Account & Security")).toBeVisible();
    await expect(page.getByText("Verified", { exact: true })).toBeVisible();

    await page.getByRole("radio", { name: "Emerald" }).click();
    const accent = await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--accent")
    );
    expect(accent).toBe("#047857");

    await page.reload();
    await expect(page.getByText("Welcome to Project Camp")).toBeVisible();
    const persistedAccent = await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--accent")
    );
    expect(persistedAccent).toBe("#047857");

    // Verify cookie-only default avoids localStorage token persistence and capture HttpOnly refreshToken cookie
    const localStorageTokens = await page.evaluate(() => ({
      access: localStorage.getItem("pc_access_token"),
      refresh: localStorage.getItem("pc_refresh_token"),
    }));
    expect(localStorageTokens).toEqual({ access: null, refresh: null });

    const rootCookies = await page.context().cookies("http://localhost:8100");
    expect(rootCookies.find((c) => c.name === "refreshToken")).toBeUndefined();

    const authCookies = await page
      .context()
      .cookies("http://localhost:8100/api/v1/auth");
    const priorRefreshToken = authCookies.find(
      (c) => c.name === "refreshToken"
    )?.value;
    expect(priorRefreshToken).toBeTruthy();

    // 5. Sign out -> Forgot password -> SMTP reset token -> Sign in with new password
    await page.getByLabel("Sign out").click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    await page.getByRole("button", { name: "Forgot password?" }).click();
    await page.getByLabel("Email address").fill("ananya@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();

    await expect(
      page.getByText("Password reset instructions have been sent to your email.")
    ).toBeVisible();

    const emailsAfterForgot = await fetchCapturedEmails();
    expect(emailsAfterForgot).toHaveLength(2);
    const resetMatch = emailsAfterForgot[1].decoded.match(
      /http:\/\/localhost:5174\/reset-password\/[a-f0-9]{40}/
    );
    expect(resetMatch).not.toBeNull();

    await page.goto(resetMatch[0]);
    await expect(
      page.getByRole("heading", { name: "Choose a new password" })
    ).toBeVisible();
    await page.getByLabel("New password").fill("NewSecret456");
    await page.getByRole("button", { name: "Update password" }).click();

    await expect(
      page.getByText("Password reset complete. Sign in with your new password.")
    ).toBeVisible();

    // Prior refresh token issued before password reset must be rejected (401)
    const revokedRes = await fetch(`${BACKEND_URL}/api/v1/auth/refresh-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: priorRefreshToken }),
    });
    expect(revokedRes.status).toBe(401);

    await page.getByLabel("Email or username").fill("ananya@example.com");
    await page.getByLabel("Password").fill("NewSecret456");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.getByText("API connected")).toBeVisible();

    // 6. Unrecognized route renders 404 fallback and Go to home returns to workspace
    await page.goto("/unrecognized-page-check");
    await expect(
      page.getByRole("heading", { name: "404 — Page not found" })
    ).toBeVisible();
    await page.getByRole("button", { name: "Go to home" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText("API connected")).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
