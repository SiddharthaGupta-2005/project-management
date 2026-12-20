import Redis from "ioredis";

let redisClient = null;
let redisClientUrl = null;
let bullMQClient = null;
let bullMQClientUrl = null;

export function isRedisConfigured() {
  return Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim());
}

export function getRedisClient() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    return null;
  }

  if (redisClient && redisClientUrl === url) {
    return redisClient;
  }

  if (redisClient) {
    redisClient.disconnect();
    redisClient = null;
  }

  redisClientUrl = url;
  redisClient = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 200, 3000),
  });

  redisClient.on("error", (err) => {
    console.error("Redis client error:", err?.message || err);
  });

  return redisClient;
}

export function getBullMQConnection() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    return null;
  }

  if (bullMQClient && bullMQClientUrl === url) {
    return bullMQClient;
  }

  if (bullMQClient) {
    bullMQClient.disconnect();
    bullMQClient = null;
  }

  bullMQClientUrl = url;
  bullMQClient = new Redis(url, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy: (times) => Math.min(times * 200, 3000),
  });

  bullMQClient.on("error", (err) => {
    console.error("BullMQ Redis connection error:", err?.message || err);
  });

  return bullMQClient;
}

export async function closeRedis() {
  const clients = [redisClient, bullMQClient].filter(Boolean);
  redisClient = null;
  redisClientUrl = null;
  bullMQClient = null;
  bullMQClientUrl = null;

  await Promise.all(
    clients.map(async (client) => {
      try {
        if (client.status === "ready") {
          await client.quit();
        } else {
          client.disconnect();
        }
      } catch {
        client.disconnect();
      }
    })
  );
}
