import { createHash } from "node:crypto";
import { getRedisClient, isRedisConnected } from "../config/redis.ts";
import env from "../config/env.ts";
import logger from "../lib/logger.ts";
import type { CachedPolicy } from "../types/index.ts";

function hashRoleIds(roleIds: string[]): string {
  const sorted = [...roleIds].sort();
  return createHash("sha256").update(sorted.join(",")).digest("hex");
}

const policyCacheService = {
  async getVersion(): Promise<number> {
    if (!isRedisConnected()) return 0;
    try {
      const client = getRedisClient();
      if (!client) return 0;
      const val = await client.get("abac:version");
      return val ? parseInt(val, 10) : 0;
    } catch (err) {
      logger.error("Policy cache getVersion failed:", err);
      return 0;
    }
  },

  async incrementVersion(): Promise<void> {
    if (!isRedisConnected()) return;
    try {
      const client = getRedisClient();
      if (!client) return;
      await client.incr("abac:version");
    } catch (err) {
      logger.error("Policy cache incrementVersion failed:", err);
    }
  },

  async getPolicies(roleIds: string[]): Promise<{ policies: CachedPolicy[] | null; version: number }> {
    if (!isRedisConnected() || env.PERMISSION_CACHE_TTL === 0) {
      return { policies: null, version: 0 };
    }
    try {
      const client = getRedisClient();
      if (!client) return { policies: null, version: 0 };

      const version = await this.getVersion();
      const hash = hashRoleIds(roleIds);
      const data = await client.get(`abac:policies:${hash}:${version}`);
      return { policies: data ? JSON.parse(data) : null, version };
    } catch (err) {
      logger.error("Policy cache read failed:", err);
      return { policies: null, version: 0 };
    }
  },

  async setPolicies(roleIds: string[], policies: CachedPolicy[], version: number): Promise<void> {
    if (!isRedisConnected() || env.PERMISSION_CACHE_TTL === 0) return;
    try {
      const client = getRedisClient();
      if (!client) return;

      const hash = hashRoleIds(roleIds);
      await client.set(
        `abac:policies:${hash}:${version}`,
        JSON.stringify(policies),
        "EX",
        env.PERMISSION_CACHE_TTL,
      );
    } catch (err) {
      logger.error("Policy cache write failed:", err);
    }
  },
};

export default policyCacheService;
