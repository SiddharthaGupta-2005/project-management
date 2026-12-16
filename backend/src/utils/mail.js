import Mailgen from "mailgen";
import nodemailer from "nodemailer";

const sendEmail = async (options) => {
  const mailGenerator = new Mailgen({
    theme: "default",
    product: {
      name: "Project Camp",
      link: process.env.CORS_ORIGIN || "http://localhost:5173",
    },
  });

  const emailTextual = mailGenerator.generatePlaintext(options.mailgenContent);
  const emailHtml = mailGenerator.generate(options.mailgenContent);

  const host = process.env.SMTP_HOST || process.env.MAILTRAP_SMTP_HOST;
  const port =
    Number(process.env.SMTP_PORT || process.env.MAILTRAP_SMTP_PORT) || 2525;
  const user = process.env.SMTP_USER || process.env.MAILTRAP_SMTP_USER;
  const pass = process.env.SMTP_PASS || process.env.MAILTRAP_SMTP_PASS;
  const isProduction = process.env.NODE_ENV === "production";

  if (!host && isProduction) {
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
    to: options.email,
    subject: options.subject,
    text: emailTextual,
    html: emailHtml,
  };

  try {
    await transporter.sendMail(mail);
  } catch (error) {
    if (isProduction) {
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
      name: username,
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
      name: username,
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
  sendEmail,
  emailVerificationMailgenContent,
  forgotPasswordMailgenContent,
};
