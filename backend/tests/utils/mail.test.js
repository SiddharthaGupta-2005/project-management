import { describe, expect, it, vi } from "vitest";

const { sendMailMock, createTransportMock } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  return { sendMailMock: sendMail, createTransportMock: createTransport };
});

vi.mock("nodemailer", () => ({
  default: {
    createTransport: createTransportMock,
  },
}));

import {
  emailVerificationMailgenContent,
  forgotPasswordMailgenContent,
  sendEmail,
} from "../../src/utils/mail.js";

describe("mail utility", () => {
  it("builds emailVerificationMailgenContent with username and verification URL", () => {
    const content = emailVerificationMailgenContent(
      "ananya",
      "http://localhost:5173/verify-email/abc123"
    );

    expect(content.body.name).toBe("ananya");
    expect(content.body.action.button.text).toBe("Verify your email");
    expect(content.body.action.button.link).toBe(
      "http://localhost:5173/verify-email/abc123"
    );
  });

  it("builds forgotPasswordMailgenContent with username and reset URL", () => {
    const content = forgotPasswordMailgenContent(
      "kabir",
      "http://localhost:5173/reset-password/xyz789"
    );

    expect(content.body.name).toBe("kabir");
    expect(content.body.action.button.text).toBe("Reset password");
    expect(content.body.action.button.link).toBe(
      "http://localhost:5173/reset-password/xyz789"
    );
  });

  it("configures nodemailer transport from env and sends generated plaintext and html", async () => {
    process.env.MAILTRAP_SMTP_HOST = "sandbox.smtp.mailtrap.io";
    process.env.MAILTRAP_SMTP_PORT = "587";
    process.env.MAILTRAP_SMTP_USER = "smtp-user";
    process.env.MAILTRAP_SMTP_PASS = "smtp-pass";
    process.env.MAIL_FROM = "team@projectcamp.dev";
    sendMailMock.mockResolvedValueOnce({ messageId: "m-1" });

    await sendEmail({
      email: "meera@example.com",
      subject: "Verify account",
      mailgenContent: emailVerificationMailgenContent(
        "meera",
        "https://app.test/verify/token123"
      ),
    });

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "sandbox.smtp.mailtrap.io",
        port: 587,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
        auth: {
          user: "smtp-user",
          pass: "smtp-pass",
        },
      })
    );
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mailArg = sendMailMock.mock.calls[0][0];
    expect(mailArg.from).toBe("team@projectcamp.dev");
    expect(mailArg.to).toBe("meera@example.com");
    expect(mailArg.subject).toBe("Verify account");
    expect(mailArg.text).toContain("https://app.test/verify/token123");
    expect(mailArg.html).toContain("Verify your email");
  });

  it("uses default port 2525 and default from address when env vars are unset", async () => {
    delete process.env.MAILTRAP_SMTP_PORT;
    delete process.env.MAIL_FROM;
    sendMailMock.mockResolvedValueOnce({ messageId: "m-2" });

    await sendEmail({
      email: "user@example.com",
      subject: "Reset",
      mailgenContent: forgotPasswordMailgenContent("user", "https://app.test/reset/t"),
    });

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ port: 2525 })
    );
    expect(sendMailMock.mock.calls[0][0].from).toBe("no-reply@projectcamp.local");
  });

  it("logs and swallows SMTP failures without throwing", async () => {
    sendMailMock.mockRejectedValueOnce(new Error("SMTP connection refused"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      sendEmail({
        email: "user@example.com",
        subject: "Verify",
        mailgenContent: emailVerificationMailgenContent("user", "https://app.test/v"),
      })
    ).resolves.toBeUndefined();

    expect(errorSpy).toHaveBeenCalledWith(
      "Email service failed silently. Verify your SMTP credentials in .env:",
      "SMTP connection refused"
    );
  });

  it("prefers provider-agnostic SMTP_* env vars and sets secure on port 465 or SMTP_SECURE", async () => {
    process.env.SMTP_HOST = "smtp.sendgrid.net";
    process.env.SMTP_PORT = "465";
    process.env.SMTP_USER = "apikey";
    process.env.SMTP_PASS = "sg-secret";
    process.env.MAILTRAP_SMTP_HOST = "sandbox.smtp.mailtrap.io";
    delete process.env.SMTP_SECURE;
    sendMailMock.mockResolvedValueOnce({ messageId: "m-3" });

    await sendEmail({
      email: "user@example.com",
      subject: "Prod Mail",
      mailgenContent: emailVerificationMailgenContent("user", "https://app.test/v"),
    });

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.sendgrid.net",
        port: 465,
        secure: true,
        auth: {
          user: "apikey",
          pass: "sg-secret",
        },
      })
    );

    process.env.SMTP_SECURE = "false";
    sendMailMock.mockResolvedValueOnce({ messageId: "m-4" });
    await sendEmail({
      email: "user@example.com",
      subject: "Override Secure",
      mailgenContent: emailVerificationMailgenContent("user", "https://app.test/v"),
    });
    expect(createTransportMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ secure: false })
    );
  });

  it("logs and rethrows SMTP errors and missing host when NODE_ENV=production", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.SMTP_HOST;
    delete process.env.MAILTRAP_SMTP_HOST;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      sendEmail({
        email: "user@example.com",
        subject: "Verify",
        mailgenContent: emailVerificationMailgenContent("user", "https://app.test/v"),
      })
    ).rejects.toThrow("SMTP host is not configured");
    expect(errorSpy).toHaveBeenCalledWith(
      "Email service failed in production:",
      "SMTP host is not configured"
    );

    process.env.SMTP_HOST = "smtp.prod.example";
    sendMailMock.mockRejectedValueOnce(new Error("Auth failed 535"));

    await expect(
      sendEmail({
        email: "user@example.com",
        subject: "Verify",
        mailgenContent: emailVerificationMailgenContent("user", "https://app.test/v"),
      })
    ).rejects.toThrow("Auth failed 535");
    expect(errorSpy).toHaveBeenCalledWith(
      "Email service failed in production:",
      "Auth failed 535"
    );
  });

  it("escapes username HTML in Mailgen content and rejects CRLF/multi-recipient email inputs", async () => {
    const content = emailVerificationMailgenContent(
      '<img src="x" onerror="alert(1)">',
      "https://app.test/verify/tok"
    );
    expect(content.body.name).toBe("&lt;img src=&quot;x&quot; onerror=&quot;alert(1)&quot;&gt;");

    await expect(
      sendEmail({
        email: "a@example.com, bcc@evil.com",
        subject: "Test",
        mailgenContent: content,
      })
    ).rejects.toThrow("Recipient email address is invalid");

    await expect(
      sendEmail({
        email: "user@example.com",
        subject: "Hello\r\nBcc: evil@attacker.com",
        mailgenContent: content,
      })
    ).rejects.toThrow("Email subject contains invalid characters");
  });
});
