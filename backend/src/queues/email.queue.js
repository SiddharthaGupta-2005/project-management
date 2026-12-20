import { Queue } from "bullmq";
import { getBullMQConnection, isRedisConfigured } from "../db/redis.js";
import {
  emailVerificationMailgenContent,
  escapeHtml,
  forgotPasswordMailgenContent,
  sendEmail,
} from "../utils/mail.js";

export const EMAIL_QUEUE_NAME = "email-jobs";

export const EMAIL_JOB_TYPES = {
  EMAIL_VERIFICATION: "email-verification",
  FORGOT_PASSWORD: "forgot-password",
  NOTIFICATION_ALERT: "notification-alert",
};

let emailQueue = null;
let emailQueueConnection = null;

export function buildMailOptionsFromJob(jobData) {
  if (!jobData || typeof jobData !== "object") {
    throw new Error("Invalid email job payload");
  }

  switch (jobData.type) {
    case EMAIL_JOB_TYPES.EMAIL_VERIFICATION:
      return {
        email: jobData.email,
        subject: jobData.subject || "Please verify your email",
        mailgenContent: emailVerificationMailgenContent(
          jobData.username,
          jobData.verificationUrl
        ),
      };
    case EMAIL_JOB_TYPES.FORGOT_PASSWORD:
      return {
        email: jobData.email,
        subject: jobData.subject || "Password reset request",
        mailgenContent: forgotPasswordMailgenContent(
          jobData.username,
          jobData.resetUrl
        ),
      };
    case EMAIL_JOB_TYPES.NOTIFICATION_ALERT:
      return {
        email: jobData.email,
        subject: jobData.subject,
        mailgenContent: {
          body: {
            name: escapeHtml(jobData.name || "Team member"),
            intro: escapeHtml(jobData.intro || jobData.subject || ""),
          },
        },
      };
    default:
      return {
        email: jobData.email,
        subject: jobData.subject,
        mailgenContent: jobData.mailgenContent,
      };
  }
}

export function getEmailQueue() {
  if (!isRedisConfigured()) {
    return null;
  }

  const connection = getBullMQConnection();
  if (!connection) {
    return null;
  }

  if (emailQueue && emailQueueConnection === connection) {
    return emailQueue;
  }

  if (emailQueue) {
    emailQueue.close().catch(() => {});
  }

  emailQueueConnection = connection;
  emailQueue = new Queue(EMAIL_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: {
        type: "exponential",
        delay: 3000,
      },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    },
  });

  emailQueue.on("error", (err) => {
    console.error("Email queue error:", err?.message || err);
  });

  return emailQueue;
}

export async function enqueueEmailJob(jobData) {
  const queue = getEmailQueue();
  if (!queue) {
    const mailOptions = buildMailOptionsFromJob(jobData);
    return sendEmail(mailOptions);
  }

  const timeoutMsRaw = Number(process.env.EMAIL_ENQUEUE_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(timeoutMsRaw) && timeoutMsRaw > 0 ? timeoutMsRaw : 5000;

  let timer;
  try {
    return await Promise.race([
      queue.add(jobData.type || "email", jobData),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("Timed out enqueuing email job to Redis"));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function closeEmailQueue() {
  if (!emailQueue) {
    return;
  }
  const q = emailQueue;
  emailQueue = null;
  emailQueueConnection = null;
  await q.close().catch(() => {});
}
