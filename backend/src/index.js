import "dotenv/config";
import mongoose from "mongoose";
import app from "./app.js";
import connectDB from "./db/index.js";
import { closeRedis } from "./db/redis.js";
import { closeEmailQueue } from "./queues/email.queue.js";
import { ensureJiraBackfill } from "./utils/jira-backfill.js";

const REQUIRED_ENV_VARS = [
  "MONGODB_URI",
  "ACCESS_TOKEN_SECRET",
  "REFRESH_TOKEN_SECRET",
  ...(process.env.NODE_ENV === "production"
    ? [
        "CORS_ORIGIN",
        "EMAIL_VERIFICATION_REDIRECT_URL",
        "FORGOT_PASSWORD_REDIRECT_URL",
      ]
    : []),
];

const missingEnvVars = REQUIRED_ENV_VARS.filter(
  (key) => !process.env[key] || !String(process.env[key]).trim()
);

if (missingEnvVars.length > 0) {
  console.error(
    "Missing required environment variables:",
    missingEnvVars.join(", ")
  );
  process.exit(1);
}

const port = process.env.PORT || 8000;
let server;
let shuttingDown = false;

const gracefulShutdown = async (signal, exitCode = 0) => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}. Shutting down gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error("Graceful shutdown timed out. Forcing exit.");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    await closeEmailQueue();
    await closeRedis();
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (err) {
    console.error("Error during graceful shutdown:", err);
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
};

process.on("SIGINT", () => gracefulShutdown("SIGINT", 0));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM", 0));

process.on("unhandledRejection", (reason) => {
  console.error(`[${new Date().toISOString()}] Unhandled Rejection:`, reason);
  gracefulShutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (error) => {
  console.error(`[${new Date().toISOString()}] Uncaught Exception:`, error);
  gracefulShutdown("uncaughtException", 1);
});

connectDB()
  .then(async () => {
    await ensureJiraBackfill();
    server = app.listen(port, () => {
      console.log(`Project Camp Backend listening on http://localhost:${port}`);
    });
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err);
    process.exit(1);
  });
