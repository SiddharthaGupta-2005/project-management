import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import healthCheckRouter from "./routes/healthcheck.routes.js";
import authRouter from "./routes/auth.routes.js";
import projectRouter from "./routes/project.routes.js";
import taskRouter from "./routes/task.routes.js";
import noteRouter from "./routes/note.routes.js";
import sprintRouter from "./routes/sprint.routes.js";
import searchRouter from "./routes/search.routes.js";
import filterRouter from "./routes/filter.routes.js";
import notificationRouter from "./routes/notification.routes.js";
import { errorHandler } from "./middlewares/error.middleware.js";
import { sanitizeRequest } from "./middlewares/sanitize.middleware.js";
import { apiLimiter, authLimiter } from "./middlewares/rate-limit.middleware.js";
import { ApiError } from "./utils/api-error.js";

function parseTrustProxy(val) {
  if (val === undefined || val === "" || val === "false") {
    return false;
  }
  if (val === "true") {
    throw new Error(
      'TRUST_PROXY="true" is insecure and disallowed; configure a hop count (e.g. "1") or trusted proxy specifier (e.g. "loopback").'
    );
  }
  if (/^\d+$/.test(val)) {
    const hops = Number(val);
    if (hops < 0 || hops > 10) {
      throw new Error("TRUST_PROXY hop count must be between 0 and 10.");
    }
    return hops;
  }
  return val;
}

function resolveCorsOrigins() {
  const isProduction = process.env.NODE_ENV === "production";
  const raw = process.env.CORS_ORIGIN;

  if (!raw || !raw.trim()) {
    if (isProduction) {
      throw new Error(
        "CORS_ORIGIN must be explicitly configured in NODE_ENV=production."
      );
    }
    return ["http://localhost:5173"];
  }

  const origins = raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length === 0) {
    throw new Error("CORS_ORIGIN must include at least one valid origin.");
  }

  for (const origin of origins) {
    if (origin === "*" || origin.toLowerCase() === "null") {
      throw new Error(
        `Insecure CORS_ORIGIN entry "${origin}" is disallowed when credentials are enabled.`
      );
    }
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS_ORIGIN URL: "${origin}".`);
    }
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.origin !== origin
    ) {
      throw new Error(
        `CORS_ORIGIN entry "${origin}" must be a clean http(s) origin without trailing slash or path.`
      );
    }
  }

  return origins;
}

const app = express();

// Security & proxy configuration
app.disable("x-powered-by");
app.set("trust proxy", parseTrustProxy(process.env.TRUST_PROXY));
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

// Basic configurations
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: true, limit: "16kb" }));
app.use(sanitizeRequest);
app.use(cookieParser());

// CORS configuration
const corsOrigin = resolveCorsOrigins();

app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Rate limiting
app.use("/api/v1", apiLimiter);
app.use("/api/v1/auth", authLimiter);

// API Routes
app.use("/api/v1/healthcheck", healthCheckRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/projects", projectRouter);
app.use("/api/v1/tasks", taskRouter);
app.use("/api/v1/notes", noteRouter);
app.use("/api/v1/sprints", sprintRouter);
app.use("/api/v1/issues", searchRouter);
app.use("/api/v1/filters", filterRouter);
app.use("/api/v1/notifications", notificationRouter);

// Root welcome route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to Project Camp Backend API v1.0.0",
  });
});

// 404 handler for unmatched routes
app.use((req, res, next) => {
  next(new ApiError(404, `Route not found: ${req.originalUrl}`));
});

// Centralized error handler
app.use(errorHandler);

export default app;
