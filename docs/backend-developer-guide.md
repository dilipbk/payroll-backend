# Backend Developer Guide

Technical documentation for the Payroll Backend API. This guide covers the full
architecture, authentication and authorization systems, API surface, error handling,
rate limiting, database design, and step-by-step instructions for extending the
codebase.

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Architecture Deep Dive](#2-architecture-deep-dive)
3. [Authentication System](#3-authentication-system)
4. [Authorization System (ABAC)](#4-authorization-system-abac)
5. [API Reference](#5-api-reference)
6. [Error Handling](#6-error-handling)
7. [Rate Limiting](#7-rate-limiting)
8. [Database](#8-database)
9. [Adding a New Entity](#9-adding-a-new-entity)
10. [Adding New Actions and Policies](#10-adding-new-actions-and-policies)
11. [Audit Logging](#11-audit-logging)

---

## 1. System Overview

### 1.1 Technology Stack

| Category        | Technology                                                        |
| --------------- | ----------------------------------------------------------------- |
| Runtime         | Node.js v24 with native TypeScript type stripping (no build step) |
| Framework       | Express 4.x                                                       |
| Database        | MongoDB via Mongoose 8.x                                          |
| Cache / Pub-Sub | Redis via ioredis                                                 |
| Auth            | jsonwebtoken (JWT), bcryptjs                                      |
| Validation      | Zod                                                               |
| Package Manager | pnpm                                                              |
| Module System   | ES modules (`"type": "module"`)                                   |

**TypeScript rules enforced by the runtime and `tsconfig.json`:**

- `.ts` extensions are **required** in all import paths.
- `import type` must be used for type-only imports (`verbatimModuleSyntax` is
  enabled in `tsconfig.json`).
- `enum` declarations are **not allowed**. Use `as const` objects instead. This
  is a hard constraint of Node v24 type stripping, which only erases syntax that
  has no runtime semantics.
- The `typescript` package is a **dev-only** dependency. It is never used at
  runtime. Its sole purpose is powering `tsc --noEmit` type checks and providing
  type information to ESLint.

### 1.2 Project Structure

```
src/
├── app.ts                  # Express app setup (middleware pipeline)
├── server.ts               # Entry point (DB connect + listen)
├── config/
│   ├── env.ts              # Zod-validated environment variables
│   ├── cors.ts             # CORS configuration
│   ├── redis.ts            # Redis client setup
│   ├── rateLimiter.ts      # Multi-layer rate limiters
│   ├── actions.ts          # ABAC action registry
│   ├── actionMap.ts        # Route-to-action mapping
│   └── policySchema.ts     # Schema metadata + condition presets
├── controllers/            # Request/response handling (asyncHandler wrapped)
├── services/               # Business logic (throws custom errors)
├── repositories/           # Data access (extends BaseRepository<T>)
├── models/                 # Mongoose schemas + interfaces
├── middlewares/
│   ├── authenticate.ts     # JWT verification + user loading
│   ├── authorize.ts        # ABAC policy evaluation
│   ├── errorHandler.ts     # Centralized error handler
│   └── notFound.ts         # 404 handler
├── lib/
│   ├── asyncHandler.ts     # Async wrapper (catches rejections)
│   ├── policyEngine.ts     # Pure ABAC evaluation functions
│   ├── fieldFilter.ts      # Field-level filtering utility
│   ├── response.ts         # sendSuccess/sendCreated helpers
│   └── logger.ts           # Winston logger
├── errors/                 # Custom error classes
├── validation/             # Zod schemas per entity
├── routes/                 # Express routers
├── seeders/                # Database seeders (idempotent)
└── types/                  # Shared TypeScript types
```

Key directories:

- **`config/`** -- Application-wide configuration. Every file here exports a
  validated, typed value that is computed once at module load time.
- **`lib/`** -- Pure or near-pure utility modules with no domain knowledge.
  `policyEngine.ts` performs zero I/O; `fieldFilter.ts` is a simple data
  projection utility.
- **`types/`** -- Shared TypeScript types (`PaginationMeta`, `PaginatedResult<T>`,
  `ValidationSchema`, ABAC context types) and Express declaration merging for
  `req.user`.

### 1.3 Environment Setup

Copy `.env.example` to `.env` and fill in values. Environment validation is
performed at startup via Zod in `src/config/env.ts`. If any required variable is
missing or malformed, the application exits immediately with a descriptive error.

#### Required Variables

| Variable             | Description                          | Constraints      |
| -------------------- | ------------------------------------ | ---------------- |
| `MONGODB_URI`        | MongoDB connection string            |                  |
| `JWT_ACCESS_SECRET`  | Signing key for access tokens        | Minimum 32 chars |
| `JWT_REFRESH_SECRET` | Signing key for refresh tokens       | Minimum 32 chars |

#### Optional Variables (with defaults)

| Variable                              | Default                  | Description                        |
| ------------------------------------- | ------------------------ | ---------------------------------- |
| `PORT`                                | `8080`                   | HTTP listen port                   |
| `DB_NAME`                             | `payroll_db`             | MongoDB database name              |
| `JWT_ACCESS_EXPIRES_IN`               | `"15m"`                  | Access token lifetime              |
| `JWT_REFRESH_EXPIRES_IN`              | `"7d"`                   | Refresh token lifetime             |
| `CORS_ORIGINS`                        | `"http://localhost:5173"`| Allowed origins (comma-separated)  |
| `LOG_LEVEL`                           | `"info"`                 | Winston log level                  |
| `REDIS_URL`                           | *(none)*                 | Redis connection URL (enables caching) |
| `TRUST_PROXY`                         | `0`                      | Express trust proxy setting        |
| `PERMISSION_CACHE_TTL`                | `60`                     | Policy cache TTL in seconds        |
| `ACCOUNT_LOCKOUT_MAX_ATTEMPTS`        | `5`                      | Failed logins before lockout       |
| `ACCOUNT_LOCKOUT_DURATION_MINUTES`    | `15`                     | Lockout duration in minutes        |
| `RATE_LIMIT_GLOBAL_WINDOW_MS`         | `900000`                 | Global rate limit window (15 min)  |
| `RATE_LIMIT_GLOBAL_MAX`              | `100`                    | Global rate limit max requests     |
| `RATE_LIMIT_AUTH_WINDOW_MS`           | `900000`                 | Auth rate limit window             |
| `RATE_LIMIT_AUTH_MAX`                | `10`                     | Auth rate limit max requests       |
| `RATE_LIMIT_REFRESH_WINDOW_MS`        | `900000`                 | Refresh rate limit window          |
| `RATE_LIMIT_REFRESH_MAX`             | `30`                     | Refresh rate limit max requests    |
| `RATE_LIMIT_USER_READ_WINDOW_MS`      | `60000`                  | User-scoped read limit window      |
| `RATE_LIMIT_USER_READ_MAX`           | `60`                     | User-scoped read limit max         |
| `RATE_LIMIT_USER_WRITE_WINDOW_MS`     | `60000`                  | User-scoped write limit window     |
| `RATE_LIMIT_USER_WRITE_MAX`          | `20`                     | User-scoped write limit max        |
| `RATE_LIMIT_USER_EXPENSIVE_WINDOW_MS` | `60000`                  | Expensive op limit window          |
| `RATE_LIMIT_USER_EXPENSIVE_MAX`      | `5`                      | Expensive op limit max             |

### 1.4 Running the Project

```bash
# Development (nodemon + Node v24 native TS, auto-restart on changes)
pnpm dev

# Production
pnpm start        # runs: node ./src/server.ts

# Seed database (order: roles -> policies -> users)
pnpm seed

# Type checking only (no build output)
pnpm typecheck    # runs: tsc --noEmit

# Linting
pnpm lint
pnpm lint:fix

# Formatting
pnpm format

# Tests (Jest + Supertest)
pnpm test

# Docker (app + MongoDB)
docker-compose up
```

---

## 2. Architecture Deep Dive

### 2.1 Layered Architecture

The application follows a strict layered pattern:

```
Routes  -->  Controllers  -->  Services  -->  Repositories  -->  Models (Mongoose)
```

**Rules governing the layers:**

1. **Controllers** never access the database directly. They delegate to services
   and format the HTTP response.
2. **Services** contain all business logic. They throw custom error classes
   (e.g., `NotFoundError`, `ConflictError`), never raw `Error` instances.
3. **Repositories** extend `BaseRepository<T>`, which provides typed CRUD
   operations and paginated queries. Repositories are the only layer that
   interacts with Mongoose models.
4. **Models** define the `I{Entity}` interface (plain data), the
   `{Entity}Document` type (Mongoose hydrated document), and the schema with
   `timestamps: true` and a `toJSON` transform that converts `_id` to `id`.

### 2.2 Request Lifecycle

The following diagram shows the full path of an HTTP request through the system:

```
Client Request
  |
  v
helmet() -> cors() -> globalLimiter -> express.json() -> morgan
  |
  v
Route Matcher (/api/v1/...)
  |
  |-- Public: /auth/*
  |     |
  |     v
  |   authLimiter / refreshLimiter -> validate() -> controller
  |
  |-- Protected: /users/*, /roles/*, /policies/*
        |
        v
      authenticate (verify JWT, check blacklist, load user -> req.user)
        |
        v
      authorize (resolve action, load policies, evaluate -> req.allowedFields)
        |
        v
      userReadLimiter + userWriteLimiter
        |
        v
      validate() -> controller -> service -> repository -> Mongoose -> MongoDB
  |
  v
Error path: asyncHandler catches -> next(error) -> errorHandler
```

**Key observations:**

- Authentication and authorization run before any rate limiters that are keyed
  by `userId`. This is intentional: the user identity must be established before
  user-scoped rate limiting can be applied.
- The `validate()` middleware runs last before the controller, ensuring that
  request bodies have already been authenticated and authorized.
- The error path is unified. Both synchronous throws and rejected promises are
  caught by `asyncHandler` and forwarded to the centralized `errorHandler`.

### 2.3 Middleware Pipeline

#### Global Middleware (from `src/app.ts`)

Applied to every request in the following order:

| Order | Middleware                              | Purpose                              |
| ----- | --------------------------------------- | ------------------------------------ |
| 1     | `helmet()`                              | Security headers                     |
| 2     | `cors(corsOptions)`                     | CORS handling                        |
| 3     | `globalLimiter`                         | 100 requests / 15 min per IP        |
| 4     | `express.json({ limit: "10kb" })`       | JSON body parsing (10 KB limit)      |
| 5     | `express.urlencoded({ extended: false })`| URL-encoded body parsing            |
| 6     | `morgan("combined")`                    | HTTP request logging via Winston     |

#### Route-Level Middleware (from `src/routes/index.ts`)

Public routes have no authentication:

```typescript
router.use("/auth", authRoutes);
```

Protected routes stack authentication, authorization, and user-scoped rate
limiting:

```typescript
router.use("/users", authenticate, authorize, userReadLimiter, userWriteLimiter, userRoutes);
router.use("/roles", authenticate, authorize, userReadLimiter, userWriteLimiter, roleRoutes);
router.use("/policies", authenticate, authorize, userReadLimiter, userWriteLimiter, policyRoutes);
```

---

## 3. Authentication System

### 3.1 Dual JWT Architecture

The system uses two distinct JWT tokens with different lifetimes and purposes:

#### Access Token

- **Lifetime:** Short-lived (default `15m`, configured via `JWT_ACCESS_EXPIRES_IN`)
- **Signed with:** `JWT_ACCESS_SECRET`
- **Payload:**
  ```json
  {
    "userId": "<ObjectId>",
    "type": "access",
    "jti": "<crypto.randomUUID()>"
  }
  ```
- **Storage:** Client-side only (typically in memory or a secure cookie)
- The `jti` (JWT ID) is a unique identifier used for blacklisting on logout

#### Refresh Token

- **Lifetime:** Long-lived (default `7d`, configured via `JWT_REFRESH_EXPIRES_IN`)
- **Signed with:** `JWT_REFRESH_SECRET`
- **Payload:**
  ```json
  {
    "userId": "<ObjectId>",
    "type": "refresh"
  }
  ```
- **Storage:** The raw token is sent to the client. A **bcrypt hash** (6 rounds)
  of the token is stored in the `user.refreshToken` field in the database. This
  field has `select: false`, so it is never returned in normal queries.

### 3.2 Login Flow

The login flow is implemented in `src/services/authService.ts`:

1. **Find user** by username with the `password` field explicitly selected
   (`select: false` by default).
2. **Check account lockout.** If `lockedUntil` is set and is in the future,
   reject the request with a message indicating how many minutes remain.
3. **Compare password** using `bcrypt.compare()`.
4. **On failure:**
   - Increment `failedLoginAttempts` by 1.
   - If `failedLoginAttempts >= ACCOUNT_LOCKOUT_MAX_ATTEMPTS` (default 5), set
     `lockedUntil` to `now + ACCOUNT_LOCKOUT_DURATION_MINUTES` (default 15 min).
   - Throw `UnauthorizedError`.
5. **On success:**
   - Reset `failedLoginAttempts` to `0` and `lockedUntil` to `null`.
   - Set `lastLoginDate` to the current timestamp.
   - Set `lastLoginIp` to the request IP address.
6. **Generate tokens:** Create both access and refresh tokens.
7. **Store refresh token:** Hash the refresh token with bcrypt (6 rounds) and
   save to `user.refreshToken` in the database.
8. **Audit log:** Fire-and-forget audit entry for the login event.
9. **Return** `{ user, accessToken, refreshToken }`.

### 3.3 Token Refresh Flow

Token refresh implements **atomic compare-and-swap (CAS) rotation** to defend
against concurrent replay attacks:

1. **Verify** the incoming refresh token JWT (signature, expiry, `type: "refresh"`).
2. **Load user** with the `refreshToken` field explicitly selected.
3. **Compare** the incoming raw token against the stored bcrypt hash using
   `bcrypt.compare()`.
4. **Generate** a new access token and a new refresh token.
5. **Atomic CAS rotation:** Call `atomicRefreshTokenRotation(userId, oldHash, newHash)`.
   This performs a `findOneAndUpdate` with a filter that includes the current
   `refreshToken` value. The update only succeeds if the stored hash has not
   changed since it was read.
6. **If CAS fails** (another request rotated the token concurrently):
   - This indicates a potential token theft or replay attack.
   - **Revoke ALL tokens** by setting `refreshToken = null` on the user document.
   - Throw an error, forcing the user to re-authenticate from scratch.
7. **Return** `{ accessToken, refreshToken }`.

This design ensures that each refresh token can only be used exactly once. If an
attacker replays a stolen refresh token after the legitimate user has already
used it, the CAS check fails, and all sessions are revoked.

### 3.4 Logout Flow

1. **Extract JTI** from the current access token payload.
2. **Blacklist the JTI** in Redis with a TTL equal to the remaining lifetime of
   the access token:
   ```
   SET bl:{jti} "1" EX {remainingTTL}
   ```
3. **Clear refresh token** in the database by setting `user.refreshToken = null`.
4. **Audit log:** Fire-and-forget audit entry for the logout event.

### 3.5 Token Blacklisting

Implemented in `src/services/tokenBlacklistService.ts`:

| Method                     | Behavior                                          |
| -------------------------- | ------------------------------------------------- |
| `add(jti, expiresAt)`      | `SET bl:{jti} "1" EX {ttl}` in Redis              |
| `isBlacklisted(jti)`       | `EXISTS bl:{jti}` in Redis                         |

**Graceful degradation:** If Redis is unavailable, `isBlacklisted()` returns
`false`. This is a deliberate trade-off favoring **availability over
consistency** -- if Redis is down, tokens remain valid until they expire
naturally.

The `authenticate` middleware (`src/middlewares/authenticate.ts`) checks the
blacklist before accepting any access token:

1. Extract the bearer token from the `Authorization` header.
2. Verify the JWT signature and decode the payload.
3. Check `tokenBlacklistService.isBlacklisted(jti)`.
4. If blacklisted, throw `UnauthorizedError`.
5. Load the full user document and attach it to `req.user`.

---

## 4. Authorization System (ABAC)

The authorization layer implements Attribute-Based Access Control (ABAC). Unlike
role-based systems that map permissions directly to roles, ABAC evaluates
**policies** against a **context** that includes subject attributes, environment
metadata, and resource properties.

### 4.1 Conceptual Model

```
User --has--> Roles <--referenced-by-- Policies --evaluated-by--> PolicyEngine
```

- **Users** have an array of role references (`roles: ObjectId[]`).
- **Policies** reference roles (the relationship is inverted: policies point to
  roles, not the other way around). A policy can also be **global** (`isGlobal: true`),
  in which case it applies to all users regardless of their roles.
- **PolicyEngine** evaluates a set of applicable policies against an action
  string and a context object, producing an allow/deny decision and an optional
  set of allowed fields.

### 4.2 Action Registry

**File:** `src/config/actions.ts`

Actions are flat string constants in `resource:action` format. There is no
database table, no separate API, and no dynamic registration. Adding a new
action is a one-line change:

```typescript
export const ACTIONS = {
  USERS_LIST: "users:list",
  USERS_READ: "users:read",
  USERS_CREATE: "users:create",
  USERS_UPDATE: "users:update",
  USERS_DELETE: "users:delete",
  USERS_ASSIGN_ROLES: "users:assign-roles",
  USERS_READ_POLICIES: "users:read-policies",

  ROLES_LIST: "roles:list",
  ROLES_READ: "roles:read",
  ROLES_CREATE: "roles:create",
  ROLES_UPDATE: "roles:update",
  ROLES_DELETE: "roles:delete",
  ROLES_ASSIGN_POLICIES: "roles:assign-policies",

  POLICIES_LIST: "policies:list",
  POLICIES_READ: "policies:read",
  POLICIES_CREATE: "policies:create",
  POLICIES_UPDATE: "policies:update",
  POLICIES_DELETE: "policies:delete",
  POLICIES_SCHEMA: "policies:schema",
} as const;
```

The `as const` assertion ensures that each value is a string literal type,
enabling type-safe references throughout the codebase.

### 4.3 Action Map

**File:** `src/config/actionMap.ts`

The action map is a static mapping from `"METHOD /path"` patterns to action
strings. It uses `path-to-regexp` to compile route patterns at module load time,
so there is no per-request compilation cost.

The exported `resolveAction(method, path)` function iterates over the compiled
patterns and returns the first match as `{ action, params }`, or `null` if no
mapping exists. The `params` object contains any path parameters extracted by
`path-to-regexp` (e.g., `{ id: "abc123" }` for a `/users/:id` route).

Example mappings:

```
GET    /api/v1/users           -> users:list
GET    /api/v1/users/:id       -> users:read
POST   /api/v1/users           -> users:create
PATCH  /api/v1/users/:id       -> users:update
DELETE /api/v1/users/:id       -> users:delete
PATCH  /api/v1/users/:id/assign-roles -> users:assign-roles
GET    /api/v1/users/:id/policies     -> users:read-policies
```

### 4.4 Policy Model

**File:** `src/models/Policy.ts`

```typescript
interface IPolicy {
  name: string;
  slug: string;                // unique, lowercase
  description: string | null;
  effect: "allow" | "deny";
  actions: string[];           // supports wildcards
  conditions: Array<{
    attribute: string;         // e.g., "subject.isActive", "env.params.id"
    operator: string;          // e.g., "$eq", "$in", "$regex"
    value: unknown;            // literal or dynamic reference (e.g., "$subject.id")
  }>;
  fields: string[] | null;     // null = unrestricted access to all fields
  roles: Types.ObjectId[];     // roles this policy applies to
  priority: number;            // higher number = evaluated first
  isSystem: boolean;           // cannot be modified or deleted via API
  isGlobal: boolean;           // applies to all users regardless of role
  deletedAt: Date | null;      // soft delete
}
```

**Database indexes:**

| Index                | Purpose                                    |
| -------------------- | ------------------------------------------ |
| `slug` (unique)      | Fast lookup by slug, uniqueness constraint  |
| `roles`              | Query policies by role membership           |
| `deletedAt`          | Soft delete filtering                       |
| `effect` + `priority`| Optimized sort for policy evaluation        |
| `isGlobal`           | Fast identification of global policies      |

### 4.5 Policy Engine

**File:** `src/lib/policyEngine.ts`

The policy engine is a collection of **pure functions with zero I/O**. It
receives pre-loaded policies and a context object, and returns a deterministic
decision.

#### `evaluate(policies, action, context)`

The evaluation algorithm implements **deny-overrides**:

1. **Sort** policies by `priority` descending (highest priority first).
2. **For each policy:**
   - a. Check if the requested `action` matches via `matchesAction()`.
   - b. Check if all conditions pass (AND logic). If `conditions` is empty, the
        policy always applies.
   - c. If the policy has `effect: "deny"` and matches, **immediately return**
        `{ allowed: false, fields: null }`. Deny overrides all allow policies.
   - d. If the policy has `effect: "allow"` and matches, add it to the list of
        matching allow policies.
3. **If no allow policies matched**, return `{ allowed: false, fields: null }`.
   This is the **implicit deny** -- if nothing explicitly allows an action, it
   is denied.
4. **Merge fields** from all matching allow policies by taking the union. If any
   matching allow policy has `fields: null`, the result is unrestricted (all
   fields allowed).
5. **Return** `{ allowed: true, fields: mergedFields }`.

#### `matchesAction(policyActions, requestedAction)`

Supports four matching modes:

| Pattern      | Example        | Matches                                    |
| ------------ | -------------- | ------------------------------------------ |
| Exact        | `"users:read"` | Only `"users:read"`                         |
| Full wildcard| `"*"`          | Every action                                |
| Resource wild| `"users:*"`    | All actions in the `users` resource          |
| Action wild  | `"*:read"`     | The `read` action across all resources       |

### 4.6 Condition Evaluation

Conditions are evaluated by the policy engine at request time. Each condition
consists of an `attribute`, an `operator`, and a `value`.

#### Supported Operators

| Operator  | Description         | Value Type     |
| --------- | ------------------- | -------------- |
| `$eq`     | Equals              | any            |
| `$ne`     | Not equals           | any            |
| `$gt`     | Greater than         | number/string  |
| `$gte`    | Greater than or equal| number/string  |
| `$lt`     | Less than            | number/string  |
| `$lte`    | Less than or equal   | number/string  |
| `$in`     | Value in array       | array          |
| `$nin`    | Value not in array   | array          |
| `$exists` | Attribute exists     | boolean        |
| `$regex`  | Regex match          | string (regex) |

#### Dynamic Value Resolution

String values that start with `$` are treated as **dynamic references** and
resolved against the evaluation context at runtime.

**`resolveAttribute(path, context)`** -- Traverses a dot-separated path through
the context object. For example, `"subject.id"` resolves to `context.subject.id`.

**`resolveValue(value, context)`** -- If the value is a string starting with
`$`, strips the `$` prefix and calls `resolveAttribute()`. Otherwise, returns
the literal value unchanged.

**Example: Self-access condition**

```json
{
  "attribute": "env.params.id",
  "operator": "$eq",
  "value": "$subject.id"
}
```

At evaluation time:
- `attribute` resolves to `context.env.params.id` (the `:id` URL parameter)
- `value` resolves to `context.subject.id` (the authenticated user's ID)
- The condition passes when the user is accessing their own record

### 4.7 Policy Context

The context object is built in the `authorize` middleware and passed to the
policy engine for evaluation:

```typescript
const context: PolicyContext = {
  subject: {
    id: user._id.toString(),
    roles: user.roles.map(r => r.toString()),
    isActive: user.isActive,
  },
  env: {
    ip: req.ip,
    method: req.method,
    timestamp: new Date().toISOString(),
    params,  // extracted from actionMap resolveAction (e.g., { id: "abc123" })
  },
};
```

**Context categories:**

| Category     | Prefix       | Description                              | Available In       |
| ------------ | ------------ | ---------------------------------------- | ------------------ |
| `subject`    | `subject.*`  | Attributes of the authenticated user     | Middleware          |
| `env`        | `env.*`      | Request metadata (IP, method, params)    | Middleware          |
| `resource`   | `resource.*` | Attributes of the target entity          | Service-layer only  |

Note that `resource` context is only available when policies are evaluated in
the service layer via `policyService.can()`, not in the middleware. The
middleware does not load the target entity.

### 4.8 Authorize Middleware

**File:** `src/middlewares/authorize.ts`

The authorize middleware runs after `authenticate` on all protected routes. Its
execution flow:

1. **Resolve action.** Call `resolveAction(req.method, req.originalUrl)` from
   the action map. This returns `{ action, params }` or `null`. If `null`, the
   route has no action mapping, and the request is denied.

2. **Build context.** Construct a `PolicyContext` from `req.user` and request
   metadata (see section 4.7).

3. **Get role IDs.** Extract the user's `roles` array (ObjectId references).

4. **Load policies.** Attempt cache-first retrieval via `policyCacheService`. On
   cache miss (or Redis unavailability), fall back to a direct database query:

   ```typescript
   Policy.find({
     $or: [
       { roles: { $in: roleIds } },
       { isGlobal: true }
     ]
   }).sort({ priority: -1 })
   ```

   This query returns all policies that either reference one of the user's roles
   or are marked as global.

5. **Evaluate.** Pass the loaded policies, the resolved action, and the context
   to `policyEngine.evaluate()`.

6. **Enforce decision.** If the result is `{ allowed: false }`, throw
   `ForbiddenError`.

7. **Attach metadata.** Set `req.allowedFields` (the merged field set from
   matching allow policies) and `req.matchedAction` (the resolved action string)
   on the request object for downstream use.

### 4.9 Policy Cache

**File:** `src/services/policyCacheService.ts`

The policy cache uses a **versioned key scheme** with O(1) invalidation:

**Key format:**
```
abac:policies:{sha256(sorted-roleIds)}:{version}
```

**Version key:**
```
abac:version
```

**How it works:**

1. On cache read, the current version is fetched from `abac:version`.
2. The cache key is constructed using the user's sorted role IDs (SHA-256 hashed)
   and the current version number.
3. If the key exists in Redis, the cached policies are returned.
4. If the key does not exist, policies are loaded from the database, serialized,
   and stored under the key with a TTL of `PERMISSION_CACHE_TTL` (default 60
   seconds).

**Invalidation:**

When any policy or role is created, updated, or deleted:

```
INCR abac:version
```

This single `INCR` command atomically bumps the version number, making all
existing cache keys stale. There is no need for `SCAN`-based invalidation or
key deletion. Stale keys simply expire after their TTL.

**Graceful degradation:** If Redis is unavailable, every request falls through
to a direct database query. The application continues to function correctly,
just without caching.

### 4.10 Field Filtering

**File:** `src/lib/fieldFilter.ts`

The `filterFields(data, allowedFields)` utility filters response data based on
the field set determined by policy evaluation:

- If `allowedFields` is `null` or `undefined`, **all data is returned**
  unmodified.
- Otherwise, only the fields listed in `allowedFields` are included in the
  output.
- The `id` field is **always included** regardless of the allowed field list.

This utility is used in controllers to apply field-level access control to
response bodies:

```typescript
const user = await userService.getById(req.params.id as string);
sendSuccess(res, "User retrieved", filterFields(user, req.allowedFields));
```

### 4.11 Policy Schema Endpoint

`GET /api/v1/policies/schema` (action: `policies:schema`)

This endpoint returns metadata that a frontend policy editor can use to build
policy creation forms with valid options:

```json
{
  "actions": ["users:list", "users:read", "users:create", "..."],
  "attributes": [
    {
      "path": "subject.id",
      "type": "string",
      "description": "The authenticated user's ID",
      "category": "subject"
    },
    {
      "path": "subject.roles",
      "type": "string[]",
      "description": "The authenticated user's role IDs",
      "category": "subject"
    },
    {
      "path": "subject.isActive",
      "type": "boolean",
      "description": "Whether the authenticated user is active",
      "category": "subject"
    },
    {
      "path": "env.params.id",
      "type": "string",
      "description": "The :id URL parameter",
      "category": "env"
    }
  ],
  "operators": [
    { "key": "$eq", "description": "Equals", "valueType": "any" },
    { "key": "$ne", "description": "Not equals", "valueType": "any" },
    { "key": "$gt", "description": "Greater than", "valueType": "number" },
    { "key": "$gte", "description": "Greater than or equal", "valueType": "number" },
    { "key": "$lt", "description": "Less than", "valueType": "number" },
    { "key": "$lte", "description": "Less than or equal", "valueType": "number" },
    { "key": "$in", "description": "Is in array", "valueType": "array" },
    { "key": "$nin", "description": "Is not in array", "valueType": "array" },
    { "key": "$exists", "description": "Field exists (value: true) or not (value: false)", "valueType": "boolean" },
    { "key": "$regex", "description": "Matches regex pattern", "valueType": "string" }
  ],
  "presets": {
    "self-only": {
      "name": "Self Only",
      "description": "Restricts access to the user's own record",
      "conditions": [
        { "attribute": "env.params.id", "operator": "$eq", "value": "$subject.id" }
      ]
    },
    "active-users-only": {
      "name": "Active Users Only",
      "description": "Denies access for inactive user accounts",
      "conditions": [
        { "attribute": "subject.isActive", "operator": "$eq", "value": false }
      ]
    },
    "own-resource": {
      "name": "Own Resource",
      "description": "Restricts access to resources owned by the user",
      "conditions": [
        { "attribute": "resource.ownerId", "operator": "$eq", "value": "$subject.id" }
      ]
    }
  }
}
```

---

## 5. API Reference

### 5.1 Response Format

All API responses follow a consistent envelope format.

**Success response:**

```json
{
  "success": true,
  "message": "User retrieved successfully",
  "data": { "id": "...", "firstName": "...", "..." : "..." },
  "meta": {
    "total": 42,
    "page": 1,
    "limit": 10,
    "totalPages": 5
  }
}
```

The `meta` field is only present on paginated list endpoints. The `data` field
may be a single object or an array depending on the endpoint.

**Error response:**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "email", "message": "Invalid email format" },
    { "field": "password", "message": "Must be at least 8 characters" }
  ]
}
```

The `errors` array is only present for validation errors. Other error types
return only `success` and `message`.

**Pagination meta type:**

```typescript
interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
```

### 5.2 Auth Endpoints

Base path: `/api/v1/auth`

All auth endpoints are **public** (no authentication required), except `logout`
and `me`.

| Method | Path              | Auth | Rate Limiter                      | Request Body                                                                         | Success Response                              |
| ------ | ----------------- | ---- | --------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------- |
| POST   | `/auth/login`     | No   | authLimiter (10/15min per IP+endpoint) | `{ username, password }`                                                             | 200: `{ user, accessToken, refreshToken }`    |
| POST   | `/auth/register`  | No   | authLimiter (10/15min per IP+endpoint) | `{ firstName, lastName, username, email, password, contactNo? }`                     | 201: `{ user, accessToken, refreshToken }`    |
| POST   | `/auth/refresh-token` | No | refreshLimiter (30/15min per IP)  | `{ refreshToken }`                                                                   | 200: `{ accessToken, refreshToken }`          |
| POST   | `/auth/logout`    | Yes  | --                                | --                                                                                   | 200: `{ message }`                            |
| GET    | `/auth/me`        | Yes  | --                                | --                                                                                   | 200: `{ user }`                               |

### 5.3 User Endpoints

Base path: `/api/v1/users`

All user endpoints are **protected** (require authentication + authorization).

| Method | Path                         | Action               | Rate Limiter           | Request Body / Params                                                         | Success Response         |
| ------ | ---------------------------- | -------------------- | ---------------------- | ----------------------------------------------------------------------------- | ------------------------ |
| GET    | `/users`                     | `users:list`         | userRead (60/min)      | Query: `page`, `limit`, `sort`                                                | 200: `{ data: [], meta }`|
| GET    | `/users/:id`                 | `users:read`         | userRead (60/min)      | Params: `id` (ObjectId)                                                       | 200: `{ data: User }`   |
| POST   | `/users`                     | `users:create`       | userWrite (20/min)     | `{ firstName, lastName, username, email, password, contactNo?, roles?, isActive? }` | 201: `{ data: User }` |
| PATCH  | `/users/:id`                 | `users:update`       | userWrite (20/min)     | `{ firstName?, lastName?, email?, contactNo?, isActive? }`                    | 200: `{ data: User }`   |
| DELETE | `/users/:id`                 | `users:delete`       | userWrite (20/min)     | Params: `id`                                                                  | 200: `{ message }`       |
| PATCH  | `/users/:id/assign-roles`    | `users:assign-roles` | expensive (5/min)      | `{ roleIds: ObjectId[] }` (minimum 1)                                         | 200: `{ data: User }`   |
| GET    | `/users/:id/policies`        | `users:read-policies`| userRead (60/min)      | Params: `id`                                                                  | 200: `{ data: Policy[] }`|

### 5.4 Role Endpoints

Base path: `/api/v1/roles`

All role endpoints are **protected**.

| Method | Path                            | Action                  | Request Body / Params                    | Success Response          |
| ------ | ------------------------------- | ----------------------- | ---------------------------------------- | ------------------------- |
| GET    | `/roles`                        | `roles:list`            | Query: `page`, `limit`, `sort`           | 200: `{ data: [], meta }` |
| GET    | `/roles/:id`                    | `roles:read`            | Params: `id`                             | 200: `{ data: Role }`     |
| POST   | `/roles`                        | `roles:create`          | `{ name, slug, description? }`           | 201: `{ data: Role }`     |
| PATCH  | `/roles/:id`                    | `roles:update`          | `{ name?, description? }`               | 200: `{ data: Role }`     |
| DELETE | `/roles/:id`                    | `roles:delete`          | Params: `id`                             | 200: `{ message }`        |
| PATCH  | `/roles/:id/assign-policies`    | `roles:assign-policies` | `{ policyIds: ObjectId[] }` (minimum 1)  | 200: `{ data: Role }`     |

### 5.5 Policy Endpoints

Base path: `/api/v1/policies`

All policy endpoints are **protected**.

| Method | Path                | Action             | Request Body / Params                                                                                              | Success Response            |
| ------ | ------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| GET    | `/policies`         | `policies:list`    | Query: `page`, `limit`, `sort`                                                                                     | 200: `{ data: [], meta }`   |
| GET    | `/policies/schema`  | `policies:schema`  | --                                                                                                                 | 200: `{ data: SchemaObj }`  |
| GET    | `/policies/:id`     | `policies:read`    | Params: `id`                                                                                                       | 200: `{ data: Policy }`     |
| POST   | `/policies`         | `policies:create`  | `{ name, slug, description?, effect, actions[], conditions?[], conditionPresets?[], fields?, roles?[], priority?, isGlobal? }` | 201: `{ data: Policy }` |
| PATCH  | `/policies/:id`     | `policies:update`  | `{ name?, description?, effect?, actions?[], conditions?[], conditionPresets?[], fields?, roles?[], priority?, isGlobal? }`   | 200: `{ data: Policy }` |
| DELETE | `/policies/:id`     | `policies:delete`  | Params: `id`                                                                                                       | 200: `{ message }`          |

**`conditionPresets`** is an array of preset keys (e.g., `["self-only",
"active-users-only"]`). These are expanded into condition objects before the
policy is saved. Presets can be combined with explicit `conditions` -- both are
merged into the final conditions array.

---

## 6. Error Handling

### 6.1 Custom Error Classes

**Directory:** `src/errors/`

All custom errors extend `AppError`, which itself extends the native `Error`
class. Every custom error has `isOperational: true`, allowing the error handler
to distinguish expected business errors from unexpected crashes.

```
AppError (base class, default status 500)
|
+-- ValidationError (400)
|     Has: errors: Array<{ field: string, message: string }>
|
+-- NotFoundError (404)
|
+-- UnauthorizedError (401)
|
+-- ForbiddenError (403)
|
+-- ConflictError (409)
|
+-- TooManyRequestsError (429)
      Has: retryAfter?: number
```

**Usage in services:**

```typescript
// Correct: throw specific error classes
throw new NotFoundError("User not found");
throw new ConflictError("Username already exists");
throw new ForbiddenError("Cannot delete system role");

// Incorrect: never throw raw errors from services
throw new Error("something went wrong");  // DO NOT DO THIS
```

### 6.2 asyncHandler

**File:** `src/lib/asyncHandler.ts`

A higher-order function that wraps async Express route handlers. It catches
rejected promises and forwards them to Express's `next()` function, eliminating
the need for try/catch blocks in controllers.

```typescript
// Controller methods are wrapped automatically:
export const getUser = asyncHandler(async (req, res) => {
  const user = await userService.getById(req.params.id as string);
  sendSuccess(res, "User retrieved", user);
  // No try/catch needed -- if getById throws, asyncHandler catches it
});
```

### 6.3 Centralized Error Handler

**File:** `src/middlewares/errorHandler.ts`

The error handler middleware processes errors in the following priority order:

| Error Type                  | Status | Handling                                               |
| --------------------------- | ------ | ------------------------------------------------------ |
| Mongoose `ValidationError`  | 400    | Extracts field-level messages                          |
| Mongoose duplicate key (11000) | 409 | Extracts the duplicate field name                      |
| Mongoose `CastError`        | 400    | "Invalid value for {path}"                             |
| JWT `JsonWebTokenError`     | 401    | "Invalid token"                                        |
| JWT `TokenExpiredError`     | 401    | "Token expired"                                        |
| Zod `ZodError`              | 400    | Extracts field-level messages                          |
| Zod `ZodValidationError`    | 400    | Extracts field-level messages                          |
| Custom `ValidationError`    | 400    | Returns the `errors` array                             |
| `TooManyRequestsError`      | 429    | Includes `retryAfter` if available                     |
| `AppError` subclasses       | varies | Uses the error's `statusCode` and `message`            |
| Unknown errors              | 500    | "Internal server error" (hides details in production)  |

In production (`NODE_ENV=production`), stack traces are never exposed for
unknown errors. Operational errors (those with `isOperational: true`) always
return their message.

---

## 7. Rate Limiting

The application implements a 6-layer rate limiting strategy. All limiters use
a Redis store when available, with automatic fallback to an in-memory store.
All limiters send `draft-7` standard rate limit headers (`RateLimit-Limit`,
`RateLimit-Remaining`, `RateLimit-Reset`).

**File:** `src/config/rateLimiter.ts`

| Layer | Name                   | Key              | Window  | Max Requests | Applied To                     |
| ----- | ---------------------- | ---------------- | ------- | ------------ | ------------------------------ |
| 1     | `globalLimiter`        | IP               | 15 min  | 100          | All routes (skips `/health`)   |
| 2a    | `authLimiter`          | IP + endpoint    | 15 min  | 10           | `/auth/login`, `/auth/register`|
| 2b    | `refreshLimiter`       | IP               | 15 min  | 30           | `/auth/refresh-token`          |
| 3a    | `userReadLimiter`      | userId           | 1 min   | 60           | Protected GET requests         |
| 3b    | `userWriteLimiter`     | userId           | 1 min   | 20           | Protected non-GET requests     |
| 4     | `userExpensiveLimiter` | userId           | 1 min   | 5            | assign-roles, assign-policies  |

**Layer descriptions:**

- **Layer 1 (Global):** Applies to every request. Uses the client IP as the key.
  Provides a broad ceiling that prevents any single IP from flooding the server.
  The `/health` endpoint is excluded.

- **Layer 2 (Auth):** Applied only to authentication endpoints. Uses IP +
  endpoint as the key for `authLimiter`, meaning login and register have
  independent limits. The `refreshLimiter` uses IP only.

- **Layer 3 (User-scoped):** Applied after authentication. Uses the
  authenticated user's ID as the key, which means these limits follow the user
  across IPs. Read operations (GET) have a higher ceiling (60/min) than write
  operations (20/min).

- **Layer 4 (Expensive):** Applied to specific expensive operations like role
  assignment and policy assignment. These operations trigger cache invalidation
  and have a very low limit (5/min).

---

## 8. Database

### 8.1 Models

All models share these conventions:

- `timestamps: true` -- Mongoose automatically manages `createdAt` and
  `updatedAt` fields.
- `toJSON` transform -- Converts `_id` to `id` and removes `__v` from
  serialized output.
- Soft delete via `deletedAt` field with pre-query middleware that automatically
  filters out soft-deleted documents.

#### User Model

**File:** `src/models/User.ts`

| Field                 | Type           | Notes                                       |
| --------------------- | -------------- | ------------------------------------------- |
| `firstName`           | `string`       | Required                                    |
| `lastName`            | `string`       | Required                                    |
| `username`            | `string`       | Required, unique                            |
| `email`               | `string`       | Required, unique                            |
| `password`            | `string`       | Required, `select: false`, bcrypt 12 rounds |
| `roles`               | `ObjectId[]`   | Refs to Role model                          |
| `isActive`            | `boolean`      | Default `true`                              |
| `contactNo`           | `string`       | Optional                                    |
| `lastLoginIp`         | `string`       | Set on successful login                     |
| `lastLoginDate`       | `Date`         | Set on successful login                     |
| `refreshToken`        | `string`       | `select: false`, bcrypt hash of token       |
| `failedLoginAttempts` | `number`       | Default `0`, for account lockout            |
| `lockedUntil`         | `Date`         | Set when lockout threshold reached          |
| `deletedAt`           | `Date | null`  | Soft delete marker                          |

**Virtuals:** `fullName` (concatenation of `firstName` and `lastName`)

**Interfaces exported:** `IUser` (plain data), `IUserMethods`, `IUserVirtuals`,
`UserDocument` (hydrated document type)

#### Role Model

**File:** `src/models/Role.ts`

| Field         | Type          | Notes                    |
| ------------- | ------------- | ------------------------ |
| `name`        | `string`      | Required, unique         |
| `slug`        | `string`      | Required, unique         |
| `description` | `string`      | Optional                 |
| `isSystem`    | `boolean`     | Default `false`          |
| `deletedAt`   | `Date | null` | Soft delete marker       |

**Interfaces exported:** `IRole`, `RoleDocument`

#### Policy Model

**File:** `src/models/Policy.ts`

See section 4.4 for the full interface definition and index details.

**Interfaces exported:** `IPolicy`, `PolicyDocument`

### 8.2 Indexes

| Model  | Index                  | Type       | Purpose                              |
| ------ | ---------------------- | ---------- | ------------------------------------ |
| User   | `deletedAt`            | Single     | Soft delete filtering                |
| User   | `email`                | Unique     | Uniqueness + lookup                  |
| User   | `username`             | Unique     | Uniqueness + lookup                  |
| User   | `roles`                | Single     | Query users by role                  |
| Role   | `deletedAt`            | Single     | Soft delete filtering                |
| Role   | `slug`                 | Unique     | Uniqueness + lookup                  |
| Policy | `slug`                 | Unique     | Uniqueness + lookup                  |
| Policy | `roles`                | Single     | Query policies by role               |
| Policy | `deletedAt`            | Single     | Soft delete filtering                |
| Policy | `effect` + `priority`  | Compound   | Optimized evaluation sort            |
| Policy | `isGlobal`             | Single     | Fast global policy identification    |

### 8.3 Seeders

**Directory:** `src/seeders/`

All seeders are **idempotent** -- they use `bulkWrite` with `upsert` operations,
so they can be run multiple times safely. Run them with `pnpm seed`.

**Execution order:** roles --> policies --> users

**Default seeded data:**

#### Admin Role

- `name`: "Admin"
- `slug`: "admin"
- `isSystem`: true

#### System Policies

| Policy                    | Priority | Effect | Actions                             | Global | Conditions                                                  | Fields                                        |
| ------------------------- | -------- | ------ | ----------------------------------- | ------ | ----------------------------------------------------------- | --------------------------------------------- |
| `superadmin-full-access`  | 1000     | allow  | `["*"]`                             | No     | None                                                        | `null` (unrestricted)                         |
| `self-profile-read`       | 100      | allow  | `["users:read", "users:read-policies"]` | Yes | `env.params.id $eq $subject.id`                             | `null` (unrestricted)                         |
| `self-profile-update`     | 100      | allow  | `["users:update"]`                  | Yes    | `env.params.id $eq $subject.id`                             | `["firstName", "lastName", "email", "contactNo"]` |
| `deny-inactive-users`     | 9999     | deny   | `["*"]`                             | Yes    | `subject.isActive $eq false`                                | `null`                                        |

- `superadmin-full-access` is associated with the Admin role and grants
  unrestricted access to all actions.
- `self-profile-read` and `self-profile-update` are global policies that allow
  every user to view and edit their own profile. The `self-profile-update` policy
  restricts editable fields to `firstName`, `lastName`, `email`, and `contactNo`.
- `deny-inactive-users` has the highest priority (9999) and is a global deny
  policy. It blocks all actions for users with `isActive: false`. Because the
  policy engine uses deny-overrides, this policy takes precedence over all allow
  policies.

#### Admin User

- Created with the password specified in the `ADMIN_DEFAULT_PASSWORD` environment
  variable.
- Assigned the Admin role.

---

## 9. Adding a New Entity

Follow this checklist when adding a new entity (e.g., "Department", "Employee")
to the system.

### Step 1: Model

**File:** `src/models/{Entity}.ts`

Create the Mongoose schema with the standard conventions:

```typescript
import { Schema, model } from "mongoose";
import type { HydratedDocument, Types } from "mongoose";

export interface IEntity {
  name: string;
  slug: string;
  description: string | null;
  deletedAt: Date | null;
}

export type EntityDocument = HydratedDocument<IEntity>;

const entitySchema = new Schema<IEntity>(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    description: { type: String, default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Soft delete query middleware
entitySchema.pre(/^find/, function () {
  (this as any).where({ deletedAt: null });
});

export const Entity = model<IEntity>("Entity", entitySchema);
```

### Step 2: Repository

**File:** `src/repositories/{entity}Repository.ts`

```typescript
import { BaseRepository } from "./baseRepository.ts";
import { Entity } from "../models/Entity.ts";
import type { IEntity } from "../models/Entity.ts";

class EntityRepository extends BaseRepository<IEntity> {
  constructor() {
    super(Entity);
  }

  // Add entity-specific query methods here
}

export const entityRepository = new EntityRepository();
```

### Step 3: Service

**File:** `src/services/{entity}Service.ts`

Implement business logic. Always throw custom error classes:

```typescript
import { entityRepository } from "../repositories/entityRepository.ts";
import { NotFoundError, ConflictError } from "../errors/index.ts";
import type { IEntity } from "../models/Entity.ts";

class EntityService {
  async getAll(query: { page?: number; limit?: number; sort?: string }) {
    return entityRepository.findWithPagination({}, query);
  }

  async getById(id: string) {
    const entity = await entityRepository.findById(id);
    if (!entity) throw new NotFoundError("Entity not found");
    return entity;
  }

  async create(data: Partial<IEntity>) {
    const existing = await entityRepository.findOne({ slug: data.slug });
    if (existing) throw new ConflictError("Entity with this slug already exists");
    return entityRepository.create(data);
  }

  async update(id: string, data: Partial<IEntity>) {
    const entity = await entityRepository.findByIdAndUpdate(id, data);
    if (!entity) throw new NotFoundError("Entity not found");
    return entity;
  }

  async delete(id: string) {
    const entity = await entityRepository.softDeleteById(id);
    if (!entity) throw new NotFoundError("Entity not found");
  }
}

export const entityService = new EntityService();
```

### Step 4: Controller

**File:** `src/controllers/{entity}Controller.ts`

Wrap all handlers in `asyncHandler`. Use `sendSuccess`/`sendCreated` helpers.
Cast `req.params.id` as `string` (Express v5 types params as
`string | string[]`):

```typescript
import { asyncHandler } from "../lib/asyncHandler.ts";
import { sendSuccess, sendCreated } from "../lib/response.ts";
import { entityService } from "../services/entityService.ts";

export const listEntities = asyncHandler(async (req, res) => {
  const result = await entityService.getAll(req.query);
  sendSuccess(res, "Entities retrieved", result.data, result.meta);
});

export const getEntity = asyncHandler(async (req, res) => {
  const entity = await entityService.getById(req.params.id as string);
  sendSuccess(res, "Entity retrieved", entity);
});

export const createEntity = asyncHandler(async (req, res) => {
  const entity = await entityService.create(req.body);
  sendCreated(res, "Entity created", entity);
});

export const updateEntity = asyncHandler(async (req, res) => {
  const entity = await entityService.update(req.params.id as string, req.body);
  sendSuccess(res, "Entity updated", entity);
});

export const deleteEntity = asyncHandler(async (req, res) => {
  await entityService.delete(req.params.id as string);
  sendSuccess(res, "Entity deleted");
});
```

### Step 5: Validation

**File:** `src/validation/{entity}Validation.ts`

Define Zod schemas with `as const` and export inferred types:

```typescript
import { z } from "zod";

export const createEntitySchema = {
  body: z.object({
    name: z.string().min(1).max(100),
    slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
    description: z.string().max(500).optional(),
  }),
} as const;

export const updateEntitySchema = {
  body: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
  }),
} as const;

export type CreateEntityBody = z.infer<typeof createEntitySchema.body>;
export type UpdateEntityBody = z.infer<typeof updateEntitySchema.body>;
```

### Step 6: Routes

**File:** `src/routes/{entity}Routes.ts`

Apply the `validate` middleware per route:

```typescript
import { Router } from "express";
import { validate } from "../validation/common.ts";
import { createEntitySchema, updateEntitySchema } from "../validation/entityValidation.ts";
import * as entityController from "../controllers/entityController.ts";

const router = Router();

router.get("/", entityController.listEntities);
router.get("/:id", entityController.getEntity);
router.post("/", validate(createEntitySchema), entityController.createEntity);
router.patch("/:id", validate(updateEntitySchema), entityController.updateEntity);
router.delete("/:id", entityController.deleteEntity);

export default router;
```

### Step 7: Mount Routes

**File:** `src/routes/index.ts`

Add the route with `authenticate` and `authorize` middleware:

```typescript
import entityRoutes from "./entityRoutes.ts";

// Inside the router setup:
router.use("/entities", authenticate, authorize, userReadLimiter, userWriteLimiter, entityRoutes);
```

### Step 8: Register Actions

**File:** `src/config/actions.ts`

Add new action constants:

```typescript
export const ACTIONS = {
  // ... existing actions ...

  ENTITIES_LIST: "entities:list",
  ENTITIES_READ: "entities:read",
  ENTITIES_CREATE: "entities:create",
  ENTITIES_UPDATE: "entities:update",
  ENTITIES_DELETE: "entities:delete",
} as const;
```

### Step 9: Add Route Mappings

**File:** `src/config/actionMap.ts`

Add route-to-action mappings:

```typescript
// Inside the route map array:
{ method: "GET",    path: "/api/v1/entities",     action: ACTIONS.ENTITIES_LIST },
{ method: "GET",    path: "/api/v1/entities/:id",  action: ACTIONS.ENTITIES_READ },
{ method: "POST",   path: "/api/v1/entities",     action: ACTIONS.ENTITIES_CREATE },
{ method: "PATCH",  path: "/api/v1/entities/:id",  action: ACTIONS.ENTITIES_UPDATE },
{ method: "DELETE", path: "/api/v1/entities/:id",  action: ACTIONS.ENTITIES_DELETE },
```

### Step 10: Create Policies

Grant access to the new actions by either:

- **API:** `POST /api/v1/policies` with the appropriate action strings.
- **Seeder:** Add entries to `src/seeders/policySeeder.ts` using the
  `bulkWrite` + `upsert` pattern.

If the Admin role's `superadmin-full-access` policy uses `actions: ["*"]`, the
admin user automatically has access to all new actions with no additional
configuration.

---

## 10. Adding New Actions and Policies

### 10.1 Adding an Action

Adding a new action is a two-file change:

1. **`src/config/actions.ts`** -- Add the action constant to the `ACTIONS`
   object. Follow the `RESOURCE_ACTION` naming convention for the key and
   `resource:action` for the value:

   ```typescript
   REPORTS_GENERATE: "reports:generate",
   ```

2. **`src/config/actionMap.ts`** -- Add the route mapping so the authorize
   middleware can resolve the action from incoming requests:

   ```typescript
   { method: "POST", path: "/api/v1/reports/generate", action: ACTIONS.REPORTS_GENERATE },
   ```

Type safety is automatic. The `ACTIONS` object uses `as const`, so any typo in
an action reference will be caught by the TypeScript compiler.

### 10.2 Creating Policies via Seeder

**File:** `src/seeders/policySeeder.ts`

Follow the existing pattern of `bulkWrite` with `updateOne` + `upsert` on the
`slug` field:

```typescript
{
  updateOne: {
    filter: { slug: "reports-access" },
    update: {
      $set: {
        name: "Reports Access",
        slug: "reports-access",
        effect: "allow",
        actions: ["reports:generate", "reports:list"],
        conditions: [],
        fields: null,
        roles: [adminRoleId],
        priority: 100,
        isSystem: false,
        isGlobal: false,
      },
    },
    upsert: true,
  },
}
```

### 10.3 Creating Policies via API

`POST /api/v1/policies` with a JSON body:

```json
{
  "name": "Reports Access",
  "slug": "reports-access",
  "effect": "allow",
  "actions": ["reports:generate", "reports:list"],
  "roles": ["<roleObjectId>"],
  "priority": 100
}
```

**Tips for policy design:**

- **Use `conditionPresets`** for common patterns. Available presets: `"self-only"`,
  `"active-users-only"`, `"own-resource"`. Example:

  ```json
  {
    "name": "Self Report Access",
    "slug": "self-report-access",
    "effect": "allow",
    "actions": ["reports:read"],
    "conditionPresets": ["self-only"],
    "isGlobal": true,
    "priority": 100
  }
  ```

- **Use wildcards** for broad grants:
  - `"*"` -- all actions
  - `"users:*"` -- all user actions
  - `"*:read"` -- all read actions across resources

- **Combine `conditions` and `conditionPresets`** -- both are merged into the
  final conditions array before saving.

- **Set priority carefully.** The seeded `deny-inactive-users` policy has
  priority `9999` and `superadmin-full-access` has priority `1000`. Place custom
  policies at appropriate levels:
  - `9000+` -- Critical deny policies
  - `1000` -- Administrative full access
  - `100-999` -- Standard allow/deny policies
  - `1-99` -- Low-priority fallback policies

- **Use `isGlobal: true`** for policies that should apply to all users
  regardless of their role assignments (e.g., self-access policies, inactive
  user denials).

- **Use `fields`** for fine-grained field-level access:

  ```json
  {
    "name": "Limited User View",
    "slug": "limited-user-view",
    "effect": "allow",
    "actions": ["users:read"],
    "fields": ["firstName", "lastName", "email"],
    "roles": ["<viewerRoleId>"],
    "priority": 100
  }
  ```

  Users with this policy can only see the `id`, `firstName`, `lastName`, and
  `email` fields. The `id` field is always included automatically by the field
  filter.

---

## 11. Audit Logging

The audit system uses a **fire-and-forget** pattern to avoid impacting request
latency. Audit log creation is asynchronous -- if it fails, the failure is
logged via Winston but does not affect the response to the client.

### Tracked Events

| Event Category | Events                                              |
| -------------- | --------------------------------------------------- |
| Authentication | `login`, `logout`                                   |
| User CRUD      | `create`, `update`, `delete` on user resources      |
| Role CRUD      | `create`, `update`, `delete` on role resources      |
| Policy CRUD    | `create`, `update`, `delete` on policy resources    |

### Audit Log Fields

| Field        | Type       | Description                                        |
| ------------ | ---------- | -------------------------------------------------- |
| `actor`      | `ObjectId` | The user who performed the action                  |
| `action`     | `string`   | The action performed (e.g., `"login"`, `"create"`) |
| `resource`   | `string`   | The resource type (e.g., `"user"`, `"role"`)       |
| `resourceId` | `ObjectId` | The ID of the affected resource                    |
| `changes`    | `object`   | For updates: the fields that changed               |
| `ip`         | `string`   | Client IP address                                  |
| `userAgent`  | `string`   | Client User-Agent header                           |

### Usage Pattern

```typescript
// Fire-and-forget -- do not await
auditService.log({
  actor: req.user._id,
  action: "create",
  resource: "user",
  resourceId: newUser._id,
  ip: req.ip,
  userAgent: req.get("user-agent"),
});
```

The `auditService.log()` call returns a Promise, but it is intentionally not
awaited. The Promise rejection is caught internally and logged, ensuring that
audit failures never cascade into request failures.

---

## Appendix: Justified Type Assertions

The codebase minimizes type assertions (`as`), but a few are required due to
library type limitations:

| Location                | Assertion                    | Reason                                                        |
| ----------------------- | ---------------------------- | ------------------------------------------------------------- |
| `src/models/User.ts`    | `this: any` in `pre(/^find/)`| Mongoose does not expose `getOptions()` in pre-hook types     |
| `src/repositories/`     | `as any` in soft delete ops  | `deletedAt` is not part of the generic `T` type               |
| Controllers             | `req.params.id as string`    | Express v5 types params as `string \| string[]`               |

These assertions are documented in the codebase and should not be removed
without verifying that upstream type definitions have been updated.
