import React, { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { createApi } from "../api/endpoints.js";

export function isDemoEnabled(env = import.meta.env) {
  if (env.VITE_ENABLE_DEMO === "true") return true;
  if (env.VITE_ENABLE_DEMO === "false") return false;
  return !env.PROD;
}

export function AuthPage({
  initialMode = "login",
  routeToken = "",
  onClearRoute,
}) {
  const { login, register, enterDemoMode } = useAuth();
  const demoEnabled = isDemoEnabled();
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const clearTokenRoute = () => {
    if (
      window.location.pathname.startsWith("/verify-email") ||
      window.location.pathname.startsWith("/reset-password")
    ) {
      window.history.replaceState({}, "", "/");
    }
    onClearRoute?.();
  };

  useEffect(() => {
    if (mode === "verify" && routeToken) {
      setBusy(true);
      setError("");
      createApi(false)
        .verifyEmail(routeToken)
        .then(() => {
          setNotice("Your email is verified. You can sign in now.");
        })
        .catch((err) => {
          setError(err.message);
        })
        .finally(() => {
          clearTokenRoute();
          setBusy(false);
        });
    }
  }, [mode, routeToken]);

  const switchMode = (next) => {
    clearTokenRoute();
    setMode(next);
    setError("");
    setNotice("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);

    try {
      if (mode === "login") {
        const isEmail = email.includes("@");
        await login(
          isEmail
            ? { email: email.trim(), password }
            : { username: email.trim().toLowerCase(), password }
        );
      } else if (mode === "register") {
        await register({
          email: email.trim(),
          username: username.trim().toLowerCase(),
          fullName: fullName.trim(),
          password,
        });
        setNotice(
          "Account created. Check your email for the verification link, then sign in."
        );
        setMode("login");
      } else if (mode === "forgot") {
        await createApi(false).forgotPassword({ email: email.trim() });
        setNotice("Password reset instructions have been sent to your email.");
      } else if (mode === "reset") {
        await createApi(false).resetPassword(routeToken, {
          newPassword: password,
        });
        clearTokenRoute();
        setNotice("Password reset complete. Sign in with your new password.");
        setMode("login");
      }
    } catch (err) {
      setError(err.message || "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <section className="auth-brand-panel">
        <div className="brand-mark">
          <span className="brand-mark-badge">P</span>
          <span>Project Camp</span>
        </div>

        <div className="auth-editorial">
          <h1>Know what your team is working on.</h1>
          <p>Tasks, notes and files for each project, in one place.</p>
          <ul className="auth-preview" aria-label="Example task list">
            {[
              ["done", "Set up the project repository", "Done"],
              ["in_progress", "Build the sign-in screen", "In progress"],
              ["todo", "Write API documentation", "To do"],
            ].map(([key, title, label]) => (
              <li key={key}>
                <span className={`status-dot ${key}`} />
                <span>{title}</span>
                <span className={`status-pill ${key}`}>{label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="auth-form-panel">
        <div className="auth-card">
          {mode === "login" && (
            <>
              <h2>Sign in</h2>
              <p className="auth-card-sub">
                Enter your email or username to open your workspace.
              </p>
            </>
          )}
          {mode === "register" && (
            <>
              <h2>Create an account</h2>
              <p className="auth-card-sub">
                Register to create projects or join your team.
              </p>
            </>
          )}
          {mode === "forgot" && (
            <>
              <h2>Reset password</h2>
              <p className="auth-card-sub">
                We&apos;ll send a reset link to your registered email address.
              </p>
            </>
          )}
          {mode === "reset" && (
            <>
              <h2>Choose a new password</h2>
              <p className="auth-card-sub">
                Enter a new password of at least 6 characters.
              </p>
            </>
          )}
          {mode === "verify" && (
            <>
              <h2>Email verification</h2>
              <p className="auth-card-sub">
                {busy
                  ? "Verifying your token..."
                  : "Verification status for your account."}
              </p>
            </>
          )}

          {error && <div className="alert-banner alert-error">{error}</div>}
          {notice && <div className="alert-banner alert-success">{notice}</div>}

          {mode !== "verify" ? (
            <form className="auth-form" onSubmit={handleSubmit}>
              {mode === "register" && (
                <>
                  <div className="field">
                    <label className="field-label" htmlFor="auth-fullname">
                      Full name
                    </label>
                    <input
                      id="auth-fullname"
                      className="input"
                      placeholder="Ananya Rao"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="auth-username">
                      Username (lowercase)
                    </label>
                    <input
                      id="auth-username"
                      className="input"
                      placeholder="ananya"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                    />
                  </div>
                </>
              )}

              {mode !== "reset" && (
                <div className="field">
                  <label className="field-label" htmlFor="auth-email">
                    {mode === "login" ? "Email or username" : "Email address"}
                  </label>
                  <input
                    id="auth-email"
                    type={mode === "login" ? "text" : "email"}
                    className="input"
                    placeholder={
                      mode === "login"
                        ? "you@company.com or username"
                        : "you@company.com"
                    }
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              )}

              {(mode === "login" || mode === "register" || mode === "reset") && (
                <div className="field">
                  <label className="field-label" htmlFor="auth-password">
                    {mode === "reset" ? "New password" : "Password"}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    className="input"
                    placeholder="••••••••"
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: "100%", marginTop: 4 }}
                disabled={busy}
              >
                {busy
                  ? "Please wait..."
                  : mode === "login"
                    ? "Sign in"
                    : mode === "register"
                      ? "Create account"
                      : mode === "forgot"
                        ? "Send reset link"
                        : "Update password"}
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "100%" }}
              onClick={() => switchMode("login")}
            >
              Continue to sign in
            </button>
          )}

          {demoEnabled && (
            <>
              <div className="auth-divider">or</div>

              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: "100%" }}
                onClick={enterDemoMode}
              >
                Try the demo workspace
              </button>
            </>
          )}

          <div className="auth-footer-links">
            {mode === "login" ? (
              <>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => switchMode("forgot")}
                >
                  Forgot password?
                </button>
                <span>
                  New here?{" "}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => switchMode("register")}
                  >
                    Create account
                  </button>
                </span>
              </>
            ) : (
              <button
                type="button"
                className="link-btn"
                onClick={() => switchMode("login")}
              >
                Back to sign in
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
