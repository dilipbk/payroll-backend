import { getRedisClient, isRedisConnected } from "../config/redis.ts";
import env from "../config/env.ts";
import logger from "../lib/logger.ts";

const KEY_PREFIX = "perms:";

const permissionCacheService = {
  async get(userId: string): Promise<string[] | null> {
    if (!isRedisConnected() || env.PERMISSION_CACHE_TTL === 0) return null;
    try {
      const client = getRedisClient();
      if (!client) return null;
      const data = await client.get(`${KEY_PREFIX}${userId}`);
      return data ? JSON.parse(data) : null;
    } catch (err) {
      logger.error("Permission cache read failed:", err);
      return null;
    }
  },

  async set(userId: string, permissions: string[]): Promise<void> {
    if (!isRedisConnected() || env.PERMISSION_CACHE_TTL === 0) return;
    try {
      const client = getRedisClient();
      if (!client) return;
      await client.set(
        `${KEY_PREFIX}${userId}`,
        JSON.stringify(permissions),
        "EX",
        env.PERMISSION_CACHE_TTL,
      );
    } catch (err) {
      logger.error("Permission cache write failed:", err);
    }
  },

  async invalidate(userId: string): Promise<void> {
    if (!isRedisConnected()) return;
    try {
      const client = getRedisClient();
      if (!client) return;
      await client.del(`${KEY_PREFIX}${userId}`);
    } catch (err) {
      logger.error("Permission cache invalidate failed:", err);
    }
  },

  async invalidateAll(): Promise<void> {
    if (!isRedisConnected()) return;
    try {
      const client = getRedisClient();
      if (!client) return;
      let cursor = "0";
      do {
        const [nextCursor, keys] = await client.scan(cursor, "MATCH", `${KEY_PREFIX}*`, "COUNT", 100);
        cursor = nextCursor;
        if (keys.length > 0) {
          await client.del(...keys);
        }
      } while (cursor !== "0");
    } catch (err) {
      logger.error("Permission cache invalidateAll failed:", err);
    }
  },
};

export default permissionCacheService;
