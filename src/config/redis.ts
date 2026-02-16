import { Redis } from "ioredis";
import env from "./env.ts";
import logger from "../lib/logger.ts";

let client: Redis | null = null;
let connected = false;

function getClient(): Redis | null {
  if (!env.REDIS_URL) return null;

  if (!client) {
    client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      retryStrategy(times: number) {
        if (times > 10) {
          logger.error("Redis: max reconnection attempts reached, giving up");
          return null;
        }
        const delay = Math.min(times * 200, 5000);
        return delay;
      },
    });

    client.on("connect", () => {
      connected = true;
      logger.info("Redis connected for rate limiting");
    });

    client.on("error", (err: Error) => {
      logger.error("Redis error:", err);
    });

    client.on("close", () => {
      connected = false;
      logger.warn("Redis disconnected, rate limiting will use in-memory store");
    });
  }

  return client;
}

export function getRedisClient(): Redis | null {
  return getClient();
}

export function isRedisConnected(): boolean {
  return connected;
}

export async function disconnectRedis(): Promise<void> {
  if (client) {
    await client.quit();
    client = null;
    connected = false;
    logger.info("Redis disconnected gracefully");
  }
}
