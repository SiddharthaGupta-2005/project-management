import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { getRedisClient } from "../db/redis.js";
import { ApiError } from "../utils/api-error.js";

const rateLimitHandler = (message) => (_req, _res, next) =>
  next(new ApiError(429, message));

const buildRateLimitStore = (prefix) => {
  const client = getRedisClient();
  if (!client) {
    return undefined;
  }
  const store = new RedisStore({
    sendCommand: (...args) => client.call(...args),
    prefix: `rl:${prefix}:`,
  });
  // rate-limit-redis fires SCRIPT LOAD unawaited in its constructor; with enableOfflineQueue: false
  // those promises reject while ioredis is still connecting, which would otherwise crash on boot.
  store.incrementScriptSha?.catch?.(() => {});
  store.getScriptSha?.catch?.(() => {});
  return store;
};

const resolveSensitiveMax = () => {
  if (process.env.SENSITIVE_AUTH_RATE_LIMIT_MAX) {
    return Number(process.env.SENSITIVE_AUTH_RATE_LIMIT_MAX) || 10;
  }
  if (process.env.AUTH_RATE_LIMIT_MAX) {
    return Number(process.env.AUTH_RATE_LIMIT_MAX) || 10;
  }
  return 10;
};

const resolveAccountMax = () => {
  if (process.env.ACCOUNT_AUTH_RATE_LIMIT_MAX) {
    return Number(process.env.ACCOUNT_AUTH_RATE_LIMIT_MAX) || 5;
  }
  if (process.env.AUTH_RATE_LIMIT_MAX) {
    return Math.max(5, Number(process.env.AUTH_RATE_LIMIT_MAX) || 5);
  }
  return 5;
};

export const createAuthRateLimiter = (options = {}) =>
  rateLimit({
    windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: buildRateLimitStore("auth"),
    passOnStoreError: true,
    handler: rateLimitHandler(
      "Too many authentication attempts. Please try again later."
    ),
    ...options,
  });

export const createSensitiveAuthRateLimiter = (options = {}) =>
  rateLimit({
    windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    limit: resolveSensitiveMax(),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: buildRateLimitStore("sensitive_auth"),
    passOnStoreError: true,
    handler: rateLimitHandler(
      "Too many sensitive authentication requests. Please try again later."
    ),
    ...options,
  });

export const createAccountAuthRateLimiter = (options = {}) =>
  rateLimit({
    windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    limit: resolveAccountMax(),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: buildRateLimitStore("account_auth"),
    passOnStoreError: true,
    keyGenerator: (req) => {
      const email =
        typeof req.body?.email === "string"
          ? req.body.email.trim().toLowerCase()
          : "";
      const username =
        typeof req.body?.username === "string"
          ? req.body.username.trim().toLowerCase()
          : "";
      const identifier = email || username || "anonymous";
      return `${req.ip}:${req.path.toLowerCase()}:${identifier}`;
    },
    handler: rateLimitHandler(
      "Too many attempts for this account. Please try again later."
    ),
    ...options,
  });

export const createApiRateLimiter = (options = {}) =>
  rateLimit({
    windowMs: Number(process.env.API_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    limit: Number(process.env.API_RATE_LIMIT_MAX) || 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: buildRateLimitStore("api"),
    passOnStoreError: true,
    skip: (req) => {
      const normalizedPath = req.path.toLowerCase();
      return (
        normalizedPath.startsWith("/auth") ||
        normalizedPath.startsWith("/healthcheck")
      );
    },
    handler: rateLimitHandler("Too many requests. Please try again later."),
    ...options,
  });

export const authLimiter = createAuthRateLimiter();
export const sensitiveAuthLimiter = createSensitiveAuthRateLimiter();
export const accountAuthLimiter = createAccountAuthRateLimiter();
export const apiLimiter = createApiRateLimiter();
