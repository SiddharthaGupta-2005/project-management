import rateLimit from "express-rate-limit";
import { ApiError } from "../utils/api-error.js";

export const createAuthRateLimiter = (options = {}) =>
  rateLimit({
    windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(
        new ApiError(
          429,
          "Too many authentication attempts. Please try again later."
        )
      ),
    ...options,
  });

export const createApiRateLimiter = (options = {}) =>
  rateLimit({
    windowMs: Number(process.env.API_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    limit: Number(process.env.API_RATE_LIMIT_MAX) || 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req) =>
      req.path.startsWith("/auth") || req.path.startsWith("/healthcheck"),
    handler: (_req, _res, next) =>
      next(new ApiError(429, "Too many requests. Please try again later.")),
    ...options,
  });

export const authLimiter = createAuthRateLimiter();
export const apiLimiter = createApiRateLimiter();
