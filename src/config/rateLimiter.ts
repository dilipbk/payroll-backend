import type { Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { getRedisClient, isRedisConnected } from "./redis.ts";
import { TooManyRequestsError } from "../errors/index.ts";
import logger from "../lib/logger.ts";
import env from "./env.ts";

// --- Store factory ---

function createStore(prefix: string): RedisStore | undefined {
  const client = getRedisClient();
  if (!client || !isRedisConnected()) return undefined;

  return new RedisStore({
    sendCommand: (...args: string[]) => client.call(args[0], ...args.slice(1)) as Promise<number | string | boolean>,
    prefix: `rl:${prefix}:`,
  });
}

// --- Key generators ---

function ipKeyGenerator(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

function userKeyGenerator(req: Request): string {
  return req.user?._id?.toString() ?? ipKeyGenerator(req);
}

function ipAndEndpointKeyGenerator(req: Request): string {
  return `${ipKeyGenerator(req)}:${req.path}`;
}

// --- Shared rate limit handler ---

function createRateLimitHandler(limiterName: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const identifier = req.user?._id?.toString() ?? req.ip ?? "unknown";
    logger.warn(`Rate limit hit [${limiterName}]: ${identifier} ${req.method} ${req.originalUrl}`);
    next(new TooManyRequestsError());
  };
}

// --- Layer 1: Global (per-IP, all routes) ---

export const globalLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_GLOBAL_WINDOW_MS,
  max: env.RATE_LIMIT_GLOBAL_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: createStore("global"),
  keyGenerator: ipKeyGenerator,
  skip: (req) => req.path === "/health",
  handler: createRateLimitHandler("global"),
});

// --- Layer 2: Auth (per-IP+endpoint, login/register) ---

export const authLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_AUTH_WINDOW_MS,
  max: env.RATE_LIMIT_AUTH_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: createStore("auth"),
  keyGenerator: ipAndEndpointKeyGenerator,
  handler: createRateLimitHandler("auth"),
});

// --- Layer 2: Refresh (per-IP, refresh-token) ---

export const refreshLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_REFRESH_WINDOW_MS,
  max: env.RATE_LIMIT_REFRESH_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: createStore("refresh"),
  keyGenerator: ipKeyGenerator,
  handler: createRateLimitHandler("refresh"),
});

// --- Layer 3: User read (per-user, GET only) ---

export const userReadLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_USER_READ_WINDOW_MS,
  max: env.RATE_LIMIT_USER_READ_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: createStore("user-read"),
  keyGenerator: userKeyGenerator,
  skip: (req) => req.method !== "GET",
  handler: createRateLimitHandler("user-read"),
});

// --- Layer 3: User write (per-user, non-GET only) ---

export const userWriteLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_USER_WRITE_WINDOW_MS,
  max: env.RATE_LIMIT_USER_WRITE_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: createStore("user-write"),
  keyGenerator: userKeyGenerator,
  skip: (req) => req.method === "GET",
  handler: createRateLimitHandler("user-write"),
});

// --- Layer 4: Expensive operations (per-user, assign-* endpoints) ---

export const userExpensiveLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_USER_EXPENSIVE_WINDOW_MS,
  max: env.RATE_LIMIT_USER_EXPENSIVE_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  store: createStore("user-expensive"),
  keyGenerator: userKeyGenerator,
  handler: createRateLimitHandler("user-expensive"),
});
