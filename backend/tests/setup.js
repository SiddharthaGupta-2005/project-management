import { afterEach, beforeEach, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  process.env.NODE_ENV = "test";
  process.env.ACCESS_TOKEN_SECRET = "test-access-secret-key-1234567890";
  process.env.ACCESS_TOKEN_EXPIRY = "1d";
  process.env.REFRESH_TOKEN_SECRET = "test-refresh-secret-key-1234567890";
  process.env.REFRESH_TOKEN_EXPIRY = "10d";
  process.env.CORS_ORIGIN = "http://localhost:5173";
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
  Object.assign(process.env, ORIGINAL_ENV);
});
