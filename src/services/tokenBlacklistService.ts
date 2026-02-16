import { getRedisClient, isRedisConnected } from "../config/redis.ts";
import logger from "../lib/logger.ts";

const KEY_PREFIX = "bl:";

const tokenBlacklistService = {
  async add(jti: string, expiresAt: number): Promise<void> {
    if (!isRedisConnected()) return;
    try {
      const client = getRedisClient();
      if (!client) return;
      const ttl = Math.max(expiresAt - Math.floor(Date.now() / 1000), 1);
      await client.set(`${KEY_PREFIX}${jti}`, "1", "EX", ttl);
    } catch (err) {
      logger.error("Token blacklist add failed:", err);
    }
  },

  async isBlacklisted(jti: string): Promise<boolean> {
    if (!isRedisConnected()) return false;
    try {
      const client = getRedisClient();
      if (!client) return false;
      const result = await client.exists(`${KEY_PREFIX}${jti}`);
      return result === 1;
    } catch (err) {
      logger.error("Token blacklist check failed:", err);
      return false;
    }
  },
};

export default tokenBlacklistService;
