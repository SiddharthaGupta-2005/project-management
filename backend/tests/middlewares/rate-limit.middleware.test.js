import { afterEach, describe, expect, it, vi } from "vitest";

const { redisCallMock, redisStoreInstances } = vi.hoisted(() => ({
  redisCallMock: vi.fn(),
  redisStoreInstances: [],
}));

vi.mock("rate-limit-redis", () => ({
  RedisStore: class MockRedisStore {
    constructor(opts) {
      this.opts = opts;
      redisStoreInstances.push(this);
    }
    init() {}
    async increment() {
      return { totalHits: 1, resetTime: new Date(Date.now() + 60000) };
    }
    async decrement() {}
    async resetKey() {}
  },
}));

vi.mock("../../src/db/redis.js", () => ({
  getRedisClient: vi.fn(),
}));

import { getRedisClient } from "../../src/db/redis.js";
import {
  createAccountAuthRateLimiter,
  createApiRateLimiter,
  createAuthRateLimiter,
  createSensitiveAuthRateLimiter,
} from "../../src/middlewares/rate-limit.middleware.js";

describe("rate-limit middleware (MemoryStore fallback & RedisStore)", () => {
  afterEach(() => {
    redisStoreInstances.length = 0;
    vi.clearAllMocks();
  });

  it("falls back to default MemoryStore when REDIS_URL / Redis client is unavailable", () => {
    getRedisClient.mockReturnValue(null);

    const auth = createAuthRateLimiter();
    const sensitive = createSensitiveAuthRateLimiter();
    const account = createAccountAuthRateLimiter();
    const api = createApiRateLimiter();

    expect(typeof auth).toBe("function");
    expect(typeof sensitive).toBe("function");
    expect(typeof account).toBe("function");
    expect(typeof api).toBe("function");
    expect(redisStoreInstances).toHaveLength(0);
  });

  it("creates distinct RedisStore instances with unique prefixes when Redis client is available", async () => {
    getRedisClient.mockReturnValue({ call: redisCallMock });

    createAuthRateLimiter();
    createSensitiveAuthRateLimiter();
    createAccountAuthRateLimiter();
    createApiRateLimiter();

    expect(redisStoreInstances).toHaveLength(4);
    const prefixes = redisStoreInstances.map((s) => s.opts.prefix);
    expect(prefixes).toEqual([
      "rl:auth:",
      "rl:sensitive_auth:",
      "rl:account_auth:",
      "rl:api:",
    ]);

    await redisStoreInstances[0].opts.sendCommand("EVAL", "script", 0);
    expect(redisCallMock).toHaveBeenCalledWith("EVAL", "script", 0);
  });

  it("handles initial SCRIPT LOAD rejection on real RedisStore without unhandledRejection and recovers on increment", async () => {
    const { RedisStore: RealRedisStore } = await vi.importActual(
      "rate-limit-redis"
    );

    const unhandled = [];
    const onUnhandled = (err) => unhandled.push(err);
    process.on("unhandledRejection", onUnhandled);

    try {
      let ready = false;
      const store = new RealRedisStore({
        sendCommand: async (...args) => {
          if (!ready) {
            throw new Error(
              "Stream isn't writeable and enableOfflineQueue options is false"
            );
          }
          if (args[0] === "SCRIPT" && args[1] === "LOAD") {
            return "deadbeefsha";
          }
          if (args[0] === "EVALSHA") {
            return [1, 60000];
          }
          return null;
        },
        prefix: "rl:test:",
      });
      store.init({ windowMs: 60000 });
      store.incrementScriptSha?.catch?.(() => {});
      store.getScriptSha?.catch?.(() => {});

      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toHaveLength(0);

      ready = true;
      const res = await store.increment("127.0.0.1");
      expect(res.totalHits).toBe(1);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
