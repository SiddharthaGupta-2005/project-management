import Mailgen from "mailgen";
import nodemailer from "nodemailer";

const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);

const validateSingleEmailRecipient = (email) => {
  if (typeof email !== "string") {
    throw new Error("Recipient email must be a single string address");
  }
  const trimmed = email.trim();
  if (
    !trimmed ||
    /[\r\n,;<>]/.test(trimmed) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)
  ) {
    throw new Error("Recipient email address is invalid");
  }
  return trimmed;
};

const validateEmailSubject = (subject) => {
  if (typeof subject !== "string") {
    throw new Error("Email subject must be a string");
  }
  if (/[\r\n]/.test(subject) || !subject.trim()) {
    throw new Error("Email subject contains invalid characters");
  }
  return subject.trim();
};

const resolveMailProductLink = () => {
  const firstOrigin = (process.env.CORS_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .find((origin) => /^https?:\/\//i.test(origin));
  return firstOrigin || "http://localhost:5173";
};

const sendEmail = async (options) => {
  const to = validateSingleEmailRecipient(options?.email);
  const subject = validateEmailSubject(options?.subject);

  const mailGenerator = new Mailgen({
    theme: "default",
    product: {
      name: "Project Camp",
      link: resolveMailProductLink(),
    },
  });

  const emailTextual = mailGenerator.generatePlaintext(options.mailgenContent);
  const emailHtml = mailGenerator.generate(options.mailgenContent);

  const host = process.env.SMTP_HOST || process.env.MAILTRAP_SMTP_HOST;
  const port =
    Number(process.env.SMTP_PORT || process.env.MAILTRAP_SMTP_PORT) || 2525;
  const user = process.env.SMTP_USER || process.env.MAILTRAP_SMTP_USER;
  const pass = process.env.SMTP_PASS || process.env.MAILTRAP_SMTP_PASS;
  const env = process.env.NODE_ENV || "development";
  const shouldThrowOnError = !["development", "test"].includes(env);

  if (!host && shouldThrowOnError) {
    const missingHostError = new Error("SMTP host is not configured");
    console.error(
      "Email service failed in production:",
      missingHostError.message
    );
    throw missingHostError;
  }

  const transportConfig = {
    host,
    port,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    auth: {
      user,
      pass,
    },
  };

  if (process.env.SMTP_SECURE !== undefined) {
    transportConfig.secure = process.env.SMTP_SECURE === "true";
  } else if (port === 465) {
    transportConfig.secure = true;
  }

  const transporter = nodemailer.createTransport(transportConfig);

  const mail = {
    from: process.env.MAIL_FROM || "no-reply@projectcamp.local",
    to,
    subject,
    text: emailTextual,
    html: emailHtml,
  };

  try {
    await transporter.sendMail(mail);
  } catch (error) {
    if (shouldThrowOnError) {
      console.error("Email service failed in production:", error.message);
      throw error;
    }
    console.error(
      "Email service failed silently. Verify your SMTP credentials in .env:",
      error.message
    );
  }
};

const emailVerificationMailgenContent = (username, verificationUrl) => {
  return {
    body: {
      name: escapeHtml(username),
      intro: "Welcome to Project Camp! We're excited to have you on board.",
      action: {
        instructions:
          "To verify your email address, please click the button below:",
        button: {
          color: "#22BC66",
          text: "Verify your email",
          link: verificationUrl,
        },
      },
      outro:
        "Need help, or have questions? Just reply to this email—we'd love to help.",
    },
  };
};

const forgotPasswordMailgenContent = (username, passwordResetUrl) => {
  return {
    body: {
      name: escapeHtml(username),
      intro: "We received a request to reset the password for your account.",
      action: {
        instructions: "To reset your password, click the button below:",
        button: {
          color: "#22BC66",
          text: "Reset password",
          link: passwordResetUrl,
        },
      },
      outro:
        "If you did not request a password reset, you can safely ignore this email.",
    },
  };
};

export {
  escapeHtml,
  sendEmail,
  emailVerificationMailgenContent,
  forgotPasswordMailgenContent,
};
