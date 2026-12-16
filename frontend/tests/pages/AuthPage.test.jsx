import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockUseAuth, mockLiveApi } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockLiveApi: {
    verifyEmail: vi.fn(),
    forgotPassword: vi.fn(),
    resetPassword: vi.fn(),
  },
}));

vi.mock("../../src/context/AuthContext.jsx", () => ({
  useAuth: mockUseAuth,
}));

vi.mock("../../src/api/endpoints.js", () => ({
  createApi: vi.fn(() => mockLiveApi),
}));

import { AuthPage, isDemoEnabled } from "../../src/pages/AuthPage.jsx";

describe("AuthPage", () => {
  let loginMock;
  let registerMock;
  let enterDemoModeMock;

  beforeEach(() => {
    loginMock = vi.fn().mockResolvedValue({});
    registerMock = vi.fn().mockResolvedValue({});
    enterDemoModeMock = vi.fn();
    mockUseAuth.mockReturnValue({
      login: loginMock,
      register: registerMock,
      enterDemoMode: enterDemoModeMock,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gates demo workspace via isDemoEnabled helper", () => {
    expect(isDemoEnabled({ PROD: true })).toBe(false);
    expect(isDemoEnabled({ PROD: false })).toBe(true);
    expect(isDemoEnabled({ PROD: false, VITE_ENABLE_DEMO: "false" })).toBe(
      false
    );
    expect(isDemoEnabled({ PROD: true, VITE_ENABLE_DEMO: "true" })).toBe(true);
  });

  it("hides demo workspace button and divider when VITE_ENABLE_DEMO=false", () => {
    vi.stubEnv("VITE_ENABLE_DEMO", "false");
    render(<AuthPage />);

    expect(
      screen.queryByRole("button", { name: "Try the demo workspace" })
    ).not.toBeInTheDocument();
    expect(screen.queryByText("or")).not.toBeInTheDocument();
  });

  it("submits email payload when identifier includes @ and username payload otherwise", async () => {
    const user = userEvent.setup();
    render(<AuthPage />);

    await user.type(screen.getByLabelText("Email or username"), " Ananya ");
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(loginMock).toHaveBeenCalledWith({
      username: "ananya",
      password: "secret123",
    });

    await user.clear(screen.getByLabelText("Email or username"));
    await user.type(
      screen.getByLabelText("Email or username"),
      " ananya@company.com "
    );
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(loginMock).toHaveBeenLastCalledWith({
      email: "ananya@company.com",
      password: "secret123",
    });
  });

  it("displays API error banner and recovers busy button state on login failure", async () => {
    const user = userEvent.setup();
    loginMock.mockRejectedValueOnce(new Error("Invalid user credentials"));
    render(<AuthPage />);

    await user.type(screen.getByLabelText("Email or username"), "ananya");
    await user.type(screen.getByLabelText("Password"), "wrongpass");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("Invalid user credentials")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("registers a new user, switches to login mode, and shows verification notice", async () => {
    const user = userEvent.setup();
    render(<AuthPage />);

    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      screen.getByRole("heading", { name: "Create an account" })
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Full name"), "  Ananya Rao ");
    await user.type(screen.getByLabelText("Username (lowercase)"), " Ananya ");
    await user.type(
      screen.getByLabelText("Email address"),
      " ananya@company.com "
    );
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(registerMock).toHaveBeenCalledWith({
      email: "ananya@company.com",
      username: "ananya",
      fullName: "Ananya Rao",
      password: "secret123",
    });
    expect(
      await screen.findByText(
        "Account created. Check your email for the verification link, then sign in."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("handles forgot password and reset password flows", async () => {
    const user = userEvent.setup();
    mockLiveApi.forgotPassword.mockResolvedValueOnce({});
    mockLiveApi.resetPassword.mockResolvedValueOnce({});

    const { unmount } = render(<AuthPage />);
    await user.click(screen.getByRole("button", { name: "Forgot password?" }));
    await user.type(screen.getByLabelText("Email address"), "user@test.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(mockLiveApi.forgotPassword).toHaveBeenCalledWith({
      email: "user@test.com",
    });
    expect(
      await screen.findByText(
        "Password reset instructions have been sent to your email."
      )
    ).toBeInTheDocument();
    unmount();

    window.history.replaceState({}, "", "/reset-password/reset-token-123");
    render(<AuthPage initialMode="reset" routeToken="reset-token-123" />);
    await user.type(screen.getByLabelText("New password"), "newpass123");
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(mockLiveApi.resetPassword).toHaveBeenCalledWith("reset-token-123", {
      newPassword: "newpass123",
    });
    expect(
      await screen.findByText(
        "Password reset complete. Sign in with your new password."
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("verifies email token on mount for verify mode (success and error) and launches demo mode", async () => {
    const user = userEvent.setup();
    mockLiveApi.verifyEmail.mockResolvedValueOnce({});

    window.history.replaceState({}, "", "/verify-email/verify-ok");
    const { unmount } = render(
      <AuthPage initialMode="verify" routeToken="verify-ok" />
    );
    expect(
      await screen.findByText("Your email is verified. You can sign in now.")
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Continue to sign in" })
    );
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
    unmount();

    mockLiveApi.verifyEmail.mockRejectedValueOnce(new Error("Token expired"));
    render(<AuthPage initialMode="verify" routeToken="verify-bad" />);
    await waitFor(() =>
      expect(screen.getByText("Token expired")).toBeInTheDocument()
    );

    await user.click(
      screen.getByRole("button", { name: "Try the demo workspace" })
    );
    expect(enterDemoModeMock).toHaveBeenCalledTimes(1);
  });
});
