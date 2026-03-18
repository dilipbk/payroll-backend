# Rate Limiting

## Table of Contents

- [Overview](#overview)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
- [Rate Limit Tiers](#rate-limit-tiers)
- [Response Headers](#response-headers)
- [Redis Store](#redis-store)
- [Business Rules](#business-rules)
- [Configuration](#configuration)
- [Test Scenarios](#test-scenarios)
- [Extension Guide](#extension-guide)
- [Related Modules](#related-modules)

---

## Overview

The Rate Limiting module implements multi-tier rate limiting using `express-rate-limit` with a Redis store (`rate-limit-redis`) and automatic in-memory fallback. It protects the API from abuse by enforcing request quotas at multiple levels: global, authentication-specific, per-user read/write, and per-user expensive operations. All limiters use draft-7 standard headers.

Key capabilities:

- Six rate limit tiers with increasing specificity
- Redis-backed distributed rate limiting across multiple instances
- Automatic fallback to in-memory store when Redis is unavailable
- User-based keying for authenticated routes with IP fallback
- Draft-7 standard rate limit response headers

---

## How It Works

1. Every incoming request first passes through the `globalLimiter` (except `/health`).
2. Auth routes additionally pass through `authLimiter` or `refreshLimiter`.
3. Protected routes pass through `userReadLimiter` (GET requests) or `userWriteLimiter` (non-GET requests).
4. Expensive operations (assign-roles, assign-policies) additionally pass through `userExpensiveLimiter`.
5. Each limiter checks the request count for the computed key (IP, IP+endpoint, or userId) against its window and max values.
6. If the limit is exceeded, the limiter logs a warning and throws `TooManyRequestsError` (HTTP 429).
7. Rate limit headers are included in every response so clients can track their remaining quota.

---

## Architecture

| File | Responsibility |
|---|---|
| `src/config/rateLimiter.ts` | Defines all 6 limiters, `createStore()` helper, key generators |

The module exports individual limiter middleware functions that are applied in `src/app.ts` (global) and `src/routes/*.ts` (route-specific).

---

## Rate Limit Tiers

Limiters are applied in layers. A single request may be evaluated by multiple limiters.

| Tier | Name | Key Generator | Window | Max Requests | Scope | Applied To |
|---|---|---|---|---|---|---|
| 1 | `globalLimiter` | IP | 15 min | 100 | All routes | `app.ts` (skips `/health`) |
| 2a | `authLimiter` | IP + endpoint | 15 min | 10 | Auth routes | login, register |
| 2b | `refreshLimiter` | IP | 15 min | 30 | Refresh route | refresh-token |
| 3a | `userReadLimiter` | userId (fallback: IP) | 1 min | 60 | GET requests | Protected routes (skips non-GET) |
| 3b | `userWriteLimiter` | userId (fallback: IP) | 1 min | 20 | Non-GET requests | Protected routes (skips GET) |
| 4 | `userExpensiveLimiter` | userId (fallback: IP) | 1 min | 5 | assign-* routes | assign-roles, assign-policies |

### Tier Stacking Examples

- `POST /api/v1/auth/login` is evaluated by: `globalLimiter` (100/15min) + `authLimiter` (10/15min)
- `GET /api/v1/users` is evaluated by: `globalLimiter` (100/15min) + `userReadLimiter` (60/1min)
- `PATCH /api/v1/users/:id` is evaluated by: `globalLimiter` (100/15min) + `userWriteLimiter` (20/1min)
- `PATCH /api/v1/users/:id/assign-roles` is evaluated by: `globalLimiter` (100/15min) + `userWriteLimiter` (20/1min) + `userExpensiveLimiter` (5/1min)

---

## Response Headers

All limiters use draft-7 standard headers (`standardHeaders: 'draft-7'`). Legacy `X-RateLimit-*` headers are disabled.

| Header | Description | Example |
|---|---|---|
| `RateLimit-Limit` | Maximum requests allowed in the current window | `100` |
| `RateLimit-Remaining` | Number of requests remaining in the current window | `87` |
| `RateLimit-Reset` | Seconds until the current window resets | `542` |

When a request is rate limited, the response includes:

- HTTP status `429 Too Many Requests`
- JSON body: `{ "success": false, "message": "Too many requests, please try again later." }`
- The rate limit headers reflecting the exhausted window

---

## Redis Store

### createStore(prefix)

The `createStore(prefix)` helper function creates a `RedisStore` instance for `express-rate-limit`:

- Keys are prefixed with `rl:{prefix}:` to namespace different limiters in Redis
- Example: the global limiter uses prefix `global`, resulting in keys like `rl:global:192.168.1.1`

### Fallback Behavior

- `createStore()` checks whether the Redis client is connected before creating a `RedisStore`
- If Redis is not connected, the function returns `undefined`
- When `express-rate-limit` receives `undefined` as the store, it falls back to its built-in `MemoryStore`
- `MemoryStore` is not shared across application instances, so rate limits are per-instance when Redis is unavailable

### Rate Limit Hit Handler

When any limiter's threshold is exceeded:

1. A warning is logged with the identifier (IP or userId) and the limiter name
2. A `TooManyRequestsError` is thrown, which the centralized error handler formats as a `429` response

---

## Business Rules

### Stacking

- Multiple limiters can apply to a single request. Each limiter evaluates independently. The most restrictive limit that is hit first will block the request.

### Health Endpoint

- The `/health` endpoint is explicitly skipped by the `globalLimiter` to ensure monitoring probes are never rate limited.

### Key Generation

- Authenticated routes (tiers 3a, 3b, 4) key by `req.user.id` when available. If the user is not attached (e.g., middleware ordering edge case), they fall back to the request IP address.
- Unauthenticated routes (tiers 1, 2a, 2b) always key by IP address.
- The `authLimiter` keys by IP + endpoint path, so login and register have separate counters for the same IP.

### Redis Failure

- If Redis goes down after the application starts, existing `RedisStore` instances may throw errors. The application should be configured to handle Redis reconnection gracefully.
- On application startup, if Redis is not connected, all limiters use in-memory stores. Rate limits will not be shared across instances in this mode.

---

## Configuration

All rate limit windows and max values are configurable via environment variables. See [Environment Variables](../references/environment-variables.md#rate-limiting) for the full list.

Default values are defined in `src/config/rateLimiter.ts` and apply when the corresponding environment variable is not set.

| Limiter | Window Env Var | Max Env Var | Default Window | Default Max |
|---|---|---|---|---|
| `globalLimiter` | — | — | 15 min | 100 |
| `authLimiter` | — | — | 15 min | 10 |
| `refreshLimiter` | — | — | 15 min | 30 |
| `userReadLimiter` | — | — | 1 min | 60 |
| `userWriteLimiter` | — | — | 1 min | 20 |
| `userExpensiveLimiter` | — | — | 1 min | 5 |

---

## Test Scenarios

These scenarios serve as a QA checklist for verifying rate limiting behavior.

### Global Limiter

| # | Scenario | Expected Result |
|---|---|---|
| 1 | Send 101 requests from same IP within 15 minutes | `429 Too Many Requests` on the 101st request |
| 2 | Verify `/health` is not rate limited | `/health` returns `200` regardless of request count |

### Auth Limiter

| # | Scenario | Expected Result |
|---|---|---|
| 3 | Send 11 login attempts from same IP within 15 minutes | `429` on the 11th attempt |
| 4 | Login and register have separate counters | 10 login + 10 register attempts all succeed from same IP |

### Refresh Limiter

| # | Scenario | Expected Result |
|---|---|---|
| 5 | Send 31 refresh-token requests from same IP within 15 minutes | `429` on the 31st request |

### User Read/Write Limiters

| # | Scenario | Expected Result |
|---|---|---|
| 6 | Send 61 GET requests as authenticated user within 1 minute | `429` on the 61st request |
| 7 | Send 21 PATCH requests as authenticated user within 1 minute | `429` on the 21st request |
| 8 | Different authenticated users have separate counters | User A and User B each get their full quota |

### Expensive Operation Limiter

| # | Scenario | Expected Result |
|---|---|---|
| 9 | Send 6 assign-roles requests within 1 minute | `429` on the 6th request |
| 10 | Send 6 assign-policies requests within 1 minute | `429` on the 6th request |

### Headers

| # | Scenario | Expected Result |
|---|---|---|
| 11 | Send any request | Response includes `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` headers |
| 12 | Send request after rate limit hit | `429` response includes rate limit headers reflecting exhausted window |

### Fallback

| # | Scenario | Expected Result |
|---|---|---|
| 13 | Redis is down at startup | Rate limiting still works using in-memory store |
| 14 | Verify in-memory mode is per-instance | Two app instances do not share rate limit counters |

---

## Extension Guide

### Adding a new rate limiter

1. Open `src/config/rateLimiter.ts`
2. Define a new limiter using `rateLimit()` with appropriate `windowMs`, `max`, `keyGenerator`, `store` (via `createStore()`), and `handler`
3. Export the new limiter
4. Apply it in the relevant route file or in `src/app.ts`

### Adjusting limits for a specific route

Apply an additional limiter directly in the route definition:

```typescript
router.patch('/:id/expensive-operation', userExpensiveLimiter, validate(schema), controller.expensiveOperation);
```

### Switching to a different store

Replace the `createStore()` implementation in `src/config/rateLimiter.ts` to use a different backing store (e.g., Memcached, DynamoDB). The `express-rate-limit` library supports any store that implements its `Store` interface.

---

## Related Modules

- [Authentication](./authentication.md) — Auth routes use dedicated `authLimiter` and `refreshLimiter`
- [User Management](./user-management.md) — User routes subject to read/write/expensive limiters
- [Role Management](./role-management.md) — Role routes subject to read/write/expensive limiters
- [Policy Management](./policy-management.md) — Policy routes subject to read/write limiters
