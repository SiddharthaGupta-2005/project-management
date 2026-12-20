import "dotenv/config";
import { pathToFileURL } from "url";
import { Worker } from "bullmq";
import { closeRedis, getBullMQConnection } from "../db/redis.js";
import {
  buildMailOptionsFromJob,
  EMAIL_QUEUE_NAME,
} from "../queues/email.queue.js";
import { sendEmail } from "../utils/mail.js";

export async function processEmailJob(job) {
  const mailOptions = buildMailOptionsFromJob(job?.data);
  await sendEmail(mailOptions);
}

export function startEmailWorker() {
  const connection = getBullMQConnection();
  if (!connection) {
    throw new Error("REDIS_URL must be configured to run the email worker");
  }

  const concurrency = Number(process.env.EMAIL_WORKER_CONCURRENCY) || 5;
  const worker = new Worker(EMAIL_QUEUE_NAME, processEmailJob, {
    connection,
    concurrency,
  });

  worker.on("completed", (job) => {
    console.log(`Email job ${job.id} (${job.name}) completed`);
  });

  worker.on("failed", (job, err) => {
    console.error(
      `Email job ${job?.id || "unknown"} (${job?.name || "email"}) failed on attempt ${job?.attemptsMade || 0}:`,
      err?.message || err
    );
  });

  worker.on("error", (err) => {
    console.error("Email worker error:", err?.message || err);
  });

  return worker;
}

const isMainModule =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const worker = startEmailWorker();
  console.log(`Email worker listening on queue "${EMAIL_QUEUE_NAME}"`);

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Email worker received ${signal}. Shutting down...`);
    try {
      await worker.close();
      await closeRedis();
      process.exit(0);
    } catch (err) {
      console.error("Error shutting down email worker:", err);
      process.exit(1);
    }
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
