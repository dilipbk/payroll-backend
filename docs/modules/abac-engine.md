# ABAC Engine

## Table of Contents

- [Overview](#overview)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
  - [Action Registry](#action-registry)
  - [Action Map](#action-map)
  - [Policy Engine](#policy-engine)
  - [Wildcard Matching](#wildcard-matching)
  - [Condition Evaluation](#condition-evaluation)
  - [Operators](#operators)
  - [Context Structure](#context-structure)
  - [Authorize Middleware](#authorize-middleware)
  - [Field Filter](#field-filter)
  - [Policy Cache](#policy-cache)
  - [Policy Schema and Presets](#policy-schema-and-presets)
  - [System Policies](#system-policies)
- [API Endpoints](#api-endpoints)
  - [Policy CRUD](#policy-crud)
  - [Policy Schema Endpoint](#policy-schema-endpoint)
- [Business Rules](#business-rules)
  - [Evaluation Rules](#evaluation-rules)
  - [Policy Scope Rules](#policy-scope-rules)
  - [Field Access Rules](#field-access-rules)
  - [System Integrity Rules](#system-integrity-rules)
- [Configuration](#configuration)
  - [Environment Variables](#environment-variables)
  - [Redis Cache Keys](#redis-cache-keys)
  - [MongoDB Indexes](#mongodb-indexes)
- [Test Scenarios](#test-scenarios)
  - [Priority and Ordering](#priority-and-ordering)
  - [Deny Overrides](#deny-overrides)
  - [Implicit Deny](#implicit-deny)
  - [Wildcard Action Matching](#wildcard-action-matching)
  - [Condition Operators](#condition-operators)
  - [Field Merging](#field-merging)
  - [Self-Access](#self-access)
  - [Global vs Role-Specific Policies](#global-vs-role-specific-policies)
  - [Cache Behavior](#cache-behavior)
  - [Edge Cases](#edge-cases)
- [Extension Guide](#extension-guide)
  - [Adding a New Action](#adding-a-new-action)
  - [Adding a New Context Attribute](#adding-a-new-context-attribute)
  - [Adding a New Operator](#adding-a-new-operator)
  - [Adding a New Condition Preset](#adding-a-new-condition-preset)
  - [Adding a New System Policy](#adding-a-new-system-policy)
- [Related Modules](#related-modules)

---

## Overview

The ABAC (Attribute-Based Access Control) engine evaluates whether a user can perform an
action based on policies that consider user attributes, environment context, and resource
properties. It replaces traditional RBAC with fine-grained, policy-driven authorization.

Unlike role-based systems where permissions are hard-coded to roles, ABAC decouples the
decision logic into policies that can be created, modified, and deleted at runtime without
code changes. Roles still exist but serve only as a grouping mechanism: policies reference
roles, and the engine evaluates all policies that apply to the requesting user's roles plus
any global policies.

Key design principles:

- **Deny overrides**: a single matching deny policy trumps any number of allow policies.
- **Implicit deny**: if no allow policy matches, the request is denied by default.
- **Pure evaluation**: the policy engine is a set of pure functions with zero I/O, making it
  deterministic and easy to test.
- **Cache-first loading**: policies are loaded from a versioned Redis cache to avoid DB
  queries on every request.
- **Field-level access**: policies can restrict which fields a user may see or modify.

### Source Files

| File | Purpose |
|------|---------|
| `src/config/actions.ts` | Action constants registry |
| `src/config/actionMap.ts` | Route-to-action mapping |
| `src/config/policySchema.ts` | Context attributes, operators, condition presets |
| `src/lib/policyEngine.ts` | Core evaluation logic (pure functions) |
| `src/lib/fieldFilter.ts` | Response field filtering utility |
| `src/middlewares/authorize.ts` | Express middleware that wires everything together |
| `src/services/policyCacheService.ts` | Versioned Redis cache for policies |
| `src/models/Policy.ts` | Mongoose model and schema |
| `src/seeders/policySeeder.ts` | System policy seeder |

---

## How It Works

The authorization flow executes on every protected request, after authentication:

1. **Request arrives** at a protected route. The `authenticate` middleware has already
   verified the JWT and attached `req.user`.

2. **Action resolution**: the `authorize` middleware calls `resolveAction(req.method,
   req.originalUrl)` which iterates over pre-compiled `path-to-regexp` matchers to find the
   matching action string (e.g., `"users:read"`). Route parameters like `:id` are extracted
   at this step and become available in the evaluation context as `env.params`.

3. **Context building**: the middleware constructs a `PolicyContext` object containing:
   - `subject`: the authenticated user's ID, role IDs, and active status
   - `env`: the request's IP, HTTP method, timestamp, and route params

4. **Policy loading**: `policyCacheService.getPolicies(roleIds)` checks Redis first. The
   cache key includes both a hash of the user's role IDs and the current ABAC version
   number. On cache miss, the middleware queries MongoDB for all policies where `roles`
   includes any of the user's roles OR `isGlobal` is true, then caches the result.

5. **Policy evaluation**: the `evaluate()` function receives the policies, the action
   string, and the context. It sorts policies by priority (highest first), then iterates:
   - Skip policies whose action patterns do not match the requested action
   - Skip policies whose conditions do not all pass
   - If a matching policy has effect `"deny"` -- return denied immediately
   - If a matching policy has effect `"allow"` -- collect it
   - After all policies: if no allow was collected, return denied (implicit deny)
   - If allows were collected, merge their field restrictions (union)

6. **Result attachment**: if allowed, `req.allowedFields` and `req.matchedAction` are set
   on the request object for downstream controllers and services to use.

7. **Field filtering**: controllers call `filterFields(data, req.allowedFields)` before
   sending the response, ensuring users only see fields they are permitted to access.

```
Request
  |
  v
authenticate (JWT verification, attach req.user)
  |
  v
authorize middleware
  |-- resolveAction(method, path) --> action + params
  |-- Build PolicyContext { subject, env }
  |-- policyCacheService.getPolicies(roleIds)
  |     |-- Cache hit? Return cached policies
  |     |-- Cache miss? Query DB, cache result
  |-- evaluate(policies, action, context)
  |     |-- Sort by priority desc
  |     |-- For each policy: match action? conditions pass?
  |     |     |-- deny match --> REJECT (403)
  |     |     |-- allow match --> collect
  |     |-- No allow collected --> REJECT (403, implicit deny)
  |     |-- Merge fields from all allow policies
  |-- Attach req.allowedFields, req.matchedAction
  |
  v
Controller
  |-- Business logic
  |-- filterFields(data, req.allowedFields)
  |
  v
Response
```

---

## Architecture

### Action Registry

**File**: `src/config/actions.ts`

A flat `as const` object mapping descriptive keys to `resource:action` format strings.
This is the single source of truth for all actions in the system.

```typescript
export const ACTIONS = {
  USERS_LIST: "users:list",
  USERS_READ: "users:read",
  USERS_CREATE: "users:create",
  // ...
} as const;

export type Action = (typeof ACTIONS)[keyof typeof ACTIONS];
```

**Current actions (19 total)**:

| Resource | Actions |
|----------|---------|
| Users (7) | `users:list`, `users:read`, `users:create`, `users:update`, `users:delete`, `users:assign-roles`, `users:read-policies` |
| Roles (6) | `roles:list`, `roles:read`, `roles:create`, `roles:update`, `roles:delete`, `roles:assign-policies` |
| Policies (6) | `policies:list`, `policies:read`, `policies:create`, `policies:update`, `policies:delete`, `policies:schema` |

Adding a new action requires adding one line to this object. No database migration, no
route registration -- just a string constant.

### Action Map

**File**: `src/config/actionMap.ts`

Maps HTTP method + URL path combinations to actions. Uses `path-to-regexp` to compile
route matchers once at module load time (not per-request).

```typescript
const routes = [
  { method: "GET",    path: "/api/v1/users",          action: ACTIONS.USERS_LIST },
  { method: "GET",    path: "/api/v1/users/:id",      action: ACTIONS.USERS_READ },
  { method: "PATCH",  path: "/api/v1/users/:id",      action: ACTIONS.USERS_UPDATE },
  // ...
];
```

The `resolveAction(method, path)` function:
- Uppercases the method
- Strips query parameters from the path
- Iterates compiled matchers until one matches
- Returns `{ action, params }` or `null` if no match

The `params` extracted here (e.g., `{ id: "507f1f77bcf86cd799439011" }`) are critical:
they populate `env.params` in the policy context, enabling self-access conditions like
`env.params.id == $subject.id`.

**Ordering matters**: the `/api/v1/policies/schema` route is defined before
`/api/v1/policies/:id` to prevent the literal "schema" from being captured as an `:id`
parameter.

### Policy Engine

**File**: `src/lib/policyEngine.ts`

The core of the ABAC system. Contains only pure functions with zero I/O, making it
deterministic, side-effect-free, and straightforward to unit test.

**Main export**: `evaluate(policies, action, context) -> { allowed, fields }`

**Algorithm (deny-overrides)**:

```
1. Sort policies by priority descending (highest number = highest priority)
2. Initialize empty allowedPolicies array
3. For each policy in sorted order:
   a. Does matchesAction(action, policy.actions) pass? If no, skip.
   b. Do ALL conditions pass? (AND logic; empty conditions = always pass) If no, skip.
   c. If effect is "deny" -> return { allowed: false, fields: null } IMMEDIATELY
   d. If effect is "allow" -> push to allowedPolicies
4. If allowedPolicies is empty -> return { allowed: false, fields: null } (implicit deny)
5. Merge fields from all allowedPolicies:
   - If any policy has fields: null -> result is unrestricted (fields: null)
   - Otherwise, union all field arrays into a Set
6. Return { allowed: true, fields: mergedFields }
```

**Internal functions**:

| Function | Signature | Purpose |
|----------|-----------|---------|
| `resolveAttribute` | `(path: string, context: PolicyContext) -> unknown` | Dot-path traversal on the context object |
| `resolveValue` | `(value: unknown, context: PolicyContext) -> unknown` | If value starts with `$`, resolve as attribute path; otherwise return as-is |
| `evaluateCondition` | `(condition: PolicyCondition, context: PolicyContext) -> boolean` | Evaluate a single condition using the appropriate operator |
| `matchesAction` | `(action: string, patterns: string[]) -> boolean` | Check if an action matches any of the policy's action patterns |
| `evaluate` | `(policies, action, context) -> PolicyEvalResult` | Main evaluation entry point |

### Wildcard Matching

The `matchesAction` function supports three forms of wildcards:

| Pattern | Matches | Does NOT Match |
|---------|---------|----------------|
| `"*"` | Any action | (matches everything) |
| `"users:*"` | `users:list`, `users:read`, `users:create`, etc. | `roles:list`, `users-admin:list` |
| `"*:read"` | `users:read`, `roles:read`, `policies:read` | `users:list`, `roles:create` |

**Implementation detail**: wildcards are converted to regex where `*` becomes `[^:]*`.
The `[^:]*` character class prevents a single `*` from crossing the colon boundary. The
standalone `"*"` pattern is handled as a special case (short-circuits to `true`) before
regex matching is attempted.

```typescript
// "users:*" -> /^users:[^:]*$/
// "*:read"  -> /^[^:]*:read$/
const regex = new RegExp("^" + pattern.replace(/\*/g, "[^:]*") + "$");
```

### Condition Evaluation

Each condition is a triplet: `{ attribute, operator, value }`.

**Attribute resolution** uses dot-path traversal on the context object:
- `"subject.id"` resolves to `context.subject.id`
- `"env.params.id"` resolves to `context.env.params.id`
- `"resource.ownerId"` resolves to `context.resource.ownerId`

**Dynamic value resolution**: if a condition's `value` starts with `$`, it is resolved
against the context rather than used literally:
- `"$subject.id"` resolves to the current user's ID at evaluation time
- This enables self-access patterns: `{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }`

**AND logic**: all conditions on a policy must pass for the policy to be considered
matching. A policy with an empty conditions array always matches (no conditions to fail).

### Operators

The engine supports 10 comparison operators:

| Operator | Description | Value Type | Behavior |
|----------|-------------|------------|----------|
| `$eq` | Equals | any | Strict equality (`===`) |
| `$ne` | Not equals | any | Strict inequality (`!==`) |
| `$gt` | Greater than | number | Both actual and expected must be numbers |
| `$gte` | Greater than or equal | number | Both must be numbers |
| `$lt` | Less than | number | Both must be numbers |
| `$lte` | Less than or equal | number | Both must be numbers |
| `$in` | Is in array | array | Expected must be an array; checks `includes(actual)` |
| `$nin` | Not in array | array | Expected must be an array; checks `!includes(actual)` |
| `$exists` | Field exists | boolean | `true`: actual is not undefined/null; `false`: actual is undefined or null |
| `$regex` | Matches pattern | string | Both must be strings; creates `new RegExp(expected).test(actual)`, returns `false` on invalid regex |

**Type safety**: numeric operators (`$gt`, `$gte`, `$lt`, `$lte`) return `false` if either
operand is not a number. The `$regex` operator catches `RegExp` constructor errors and
returns `false` rather than throwing. Unknown operators return `false`.

### Context Structure

The `PolicyContext` object is built by the authorize middleware and passed to the engine:

```typescript
interface PolicyContext {
  subject: {
    id: string;          // user._id.toString()
    roles: string[];     // user role IDs as strings
    isActive: boolean;   // user.isActive
  };
  env: {
    ip: string;          // req.ip
    method: string;      // HTTP method (uppercase)
    timestamp: string;   // ISO 8601 string
    params: Record<string, string>;  // route params (e.g., { id: "..." })
  };
  resource?: Record<string, unknown>;  // optional, for service-layer checks
}
```

The `resource` field is not populated by the middleware (it does not know the target
entity at that point). It is available for service-layer authorization checks where the
resource has already been loaded from the database.

### Registered Context Attributes

Defined in `src/config/policySchema.ts`, these are the documented attributes available for
policy conditions:

| Path | Type | Category | Description |
|------|------|----------|-------------|
| `subject.id` | string | subject | Authenticated user's ID |
| `subject.roles` | string[] | subject | User's role IDs |
| `subject.isActive` | boolean | subject | Whether the user account is active |
| `env.ip` | string | env | Client IP address |
| `env.method` | string | env | HTTP method (GET, POST, PATCH, DELETE) |
| `env.timestamp` | string | env | Request timestamp (ISO 8601) |
| `env.params.id` | string | env | Route parameter `:id` (target resource ID) |
| `resource.ownerId` | string | resource | Owner ID of the target resource |

### Authorize Middleware

**File**: `src/middlewares/authorize.ts`

The middleware that ties all components together. Applied to every protected route.

**Step-by-step flow**:

1. `resolveAction(req.method, req.originalUrl)` -- determine the action and extract route
   params. If no match, throw `ForbiddenError("Unknown action")`.

2. Build `PolicyContext` from `req.user` and request metadata.

3. Check that the user has at least one role. Users with no roles are immediately denied
   with `ForbiddenError("No roles assigned")`.

4. Call `policyCacheService.getPolicies(roleIds)` which returns `{ policies, version }`.
   On cache miss (`policies` is null), query MongoDB for policies where `roles` includes
   any of the user's role IDs OR `isGlobal` is true. Sort by priority descending. Cache
   the result with fire-and-forget (errors are swallowed).

5. Call `evaluate(policies, action, context)` to get `{ allowed, fields }`.

6. If not allowed, throw `ForbiddenError("You do not have permission to perform this action")`.

7. If allowed, attach `req.allowedFields` (the merged field list or `null` for unrestricted)
   and `req.matchedAction` (the resolved action string) to the request object.

### Field Filter

**File**: `src/lib/fieldFilter.ts`

A utility function used by controllers to restrict response data based on policy-granted
field access.

```typescript
function filterFields<T extends Record<string, unknown>>(
  data: T,
  allowedFields: string[] | null | undefined,
): Partial<T>
```

**Behavior**:
- If `allowedFields` is null or undefined, returns the full data object (unrestricted).
- Otherwise, returns a new object containing only the specified fields.
- The `id` field is always included regardless of the allowedFields list.

### Policy Cache

**File**: `src/services/policyCacheService.ts`

Implements a versioned cache strategy using Redis. Instead of scanning and deleting
individual cache keys when policies change (O(n)), it increments a version counter (O(1)).
Old cache entries expire naturally via TTL.

**Cache key format**: `abac:policies:{hash}:{version}`
- `{hash}`: SHA-256 of the sorted, comma-joined role IDs
- `{version}`: current value of the `abac:version` counter

**Methods**:

| Method | Description |
|--------|-------------|
| `getVersion()` | Read `abac:version` from Redis (returns 0 if Redis is down) |
| `incrementVersion()` | `INCR abac:version` -- invalidates all cached entries |
| `getPolicies(roleIds)` | Look up cached policies by role hash + version |
| `setPolicies(roleIds, policies, version)` | Store policies with TTL from `PERMISSION_CACHE_TTL` |

**Graceful degradation**: every method checks `isRedisConnected()` and returns safe
defaults if Redis is unavailable. The system falls back to direct DB queries on every
request. Cache writes use fire-and-forget (`.catch(() => {})`) so they never block the
request.

**Invalidation**: when a policy is created, updated, or deleted, the policy service calls
`policyCacheService.incrementVersion()`. This makes all existing cache keys stale because
the version component no longer matches. Stale entries are cleaned up by Redis TTL.

### Policy Schema and Presets

**File**: `src/config/policySchema.ts`

Exports metadata about the ABAC system for the `GET /api/v1/policies/schema` endpoint,
and provides condition presets for common patterns.

**Condition presets** (3 total):

| Key | Name | Conditions | Typical Use |
|-----|------|------------|-------------|
| `self-only` | Self Only | `env.params.id $eq $subject.id` | Allow access only to user's own resource |
| `active-users-only` | Active Users Only | `subject.isActive $eq false` | Deny effect -- block inactive users |
| `own-resource` | Own Resource | `resource.ownerId $eq $subject.id` | Service-layer resource ownership check |

The `expandPresets(presetKeys)` function converts preset keys into condition arrays,
throwing a `ValidationError` for unknown preset keys.

### System Policies

Four system policies are seeded via `pnpm seed` (idempotent upsert). They cannot be
modified or deleted through the API.

**1. superadmin-full-access** (slug: `superadmin-full-access`)
- Effect: `allow`
- Actions: `["*"]` (all actions)
- Conditions: none
- Fields: `null` (unrestricted)
- Priority: `1000`
- Global: `false` (role-specific, assigned to Admin role)
- Purpose: grants the Admin role unrestricted access to everything

**2. self-profile-read** (slug: `self-profile-read`)
- Effect: `allow`
- Actions: `["users:read", "users:read-policies"]`
- Conditions: `env.params.id $eq $subject.id`
- Fields: `null` (unrestricted)
- Priority: `100`
- Global: `true` (applies to all authenticated users)
- Purpose: every user can read their own profile and view their own policies

**3. self-profile-update** (slug: `self-profile-update`)
- Effect: `allow`
- Actions: `["users:update"]`
- Conditions: `env.params.id $eq $subject.id`
- Fields: `["firstName", "lastName", "email", "contactNo"]`
- Priority: `100`
- Global: `true`
- Purpose: every user can update limited fields on their own profile

**4. deny-inactive-users** (slug: `deny-inactive-users`)
- Effect: `deny`
- Actions: `["*"]` (all actions)
- Conditions: `subject.isActive $eq false`
- Fields: `null`
- Priority: `9999` (highest -- evaluated first, short-circuits everything)
- Global: `true`
- Purpose: blocks all access for deactivated accounts, including admins

---

## API Endpoints

### Policy CRUD

All policy endpoints require authentication and authorization. Mounted at `/api/v1/policies`.

| Method | Path | Action | Description |
|--------|------|--------|-------------|
| `GET` | `/api/v1/policies` | `policies:list` | List policies with pagination |
| `GET` | `/api/v1/policies/schema` | `policies:schema` | Get ABAC schema (attributes, operators, presets) |
| `GET` | `/api/v1/policies/:id` | `policies:read` | Get a single policy by ID |
| `POST` | `/api/v1/policies` | `policies:create` | Create a new policy |
| `PATCH` | `/api/v1/policies/:id` | `policies:update` | Update an existing policy |
| `DELETE` | `/api/v1/policies/:id` | `policies:delete` | Soft-delete a policy |

### Policy Schema Endpoint

`GET /api/v1/policies/schema` returns the available context attributes, operators, condition
presets, and action constants. This endpoint is intended for admin UIs to dynamically build
policy creation forms.

Response shape:
```json
{
  "success": true,
  "data": {
    "contextAttributes": [...],
    "operators": [...],
    "conditionPresets": {...},
    "actions": {...}
  }
}
```

---

## Business Rules

### Evaluation Rules

- **Deny always overrides allow.** A matching deny policy causes immediate rejection
  regardless of how many allow policies also match, regardless of priority values.
- **No matching policies = implicit deny.** A user with zero matching allow policies is
  denied. There is no "default allow" state.
- **Higher priority policies are evaluated first** (sorted descending), but this only
  affects which deny policy is encountered first. Deny at any priority short-circuits.
- **Conditions use AND logic.** All conditions on a single policy must pass for it to be
  considered matching. There is no OR grouping within a single policy. To express OR
  logic, create separate policies.

### Policy Scope Rules

- **Global policies** (`isGlobal: true`) apply to all authenticated users regardless of
  their roles.
- **Role-specific policies** apply only to users who hold the referenced role(s).
- **System policies** (`isSystem: true`) cannot be modified or deleted via the API.
- **Users with no roles** are immediately denied before policy evaluation even begins
  (short-circuit in the authorize middleware).

### Field Access Rules

- Fields from multiple matching allow policies are **merged** (union of all field arrays).
- If any matching allow policy has `fields: null`, the result is **unrestricted** -- the
  user sees all fields.
- The `id` field is **always included** in filtered responses, even if not listed in
  allowedFields.

### System Integrity Rules

- Soft-deleted policies (`deletedAt` is not null) are excluded from all queries by default
  via a Mongoose pre-find hook.
- Policy slugs are unique and lowercase.
- At least one action is required per policy (validated at the model level).
- The `effect` field must be either `"allow"` or `"deny"`.
- Condition operators are validated against the enum at the model level.

---

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PERMISSION_CACHE_TTL` | (see env.ts) | Cache TTL in seconds. Set to `0` to disable caching entirely. |

### Redis Cache Keys

| Key | Type | Description |
|-----|------|-------------|
| `abac:version` | integer | Global version counter. Incremented on any policy mutation. |
| `abac:policies:{hash}:{version}` | JSON string | Cached policy array for a specific role combination at a specific version. |

### MongoDB Indexes

Defined on the `Policy` model (`src/models/Policy.ts`):

| Index | Purpose |
|-------|---------|
| `{ slug: 1 }` (unique) | Fast lookup by slug, enforce uniqueness |
| `{ roles: 1 }` | Efficient query for policies by role membership |
| `{ deletedAt: 1 }` | Soft-delete filtering |
| `{ effect: 1, priority: -1 }` | Sorting by effect and priority for evaluation |
| `{ isGlobal: 1 }` | Efficient query for global policies |

---

## Test Scenarios

### Priority and Ordering

- Create an allow policy (priority 10) and a deny policy (priority 5) for the same action.
  Result: denied. Deny overrides regardless of priority.
- Create two allow policies (priority 100 and 50) with different fields for the same
  action. Result: allowed, fields merged from both policies.
- Create a deny policy (priority 9999) and an allow policy (priority 1) for the same
  action. Result: denied. Even though deny is evaluated first due to higher priority, the
  result would be the same regardless of order -- deny always wins.

### Deny Overrides

- User has an allow policy and a deny policy for the same action. Result: denied.
- User has a deny policy for `"*"` and an allow policy for a specific action. Result:
  denied.
- User has a deny policy with conditions that do NOT match, plus an allow policy. Result:
  allowed (the deny policy's conditions failed, so it was skipped).
- User has a deny policy with matching conditions. Result: denied immediately, allow
  policies are not considered.

### Implicit Deny

- User with no matching allow policies for the requested action. Result: denied.
- User with a self-access condition targeting a different user's profile. Result: denied
  (condition does not match, so the allow policy is skipped, leaving zero matches).
- New action added to the system with no policies granting access. Result: denied for all
  users (except those with wildcard allow like superadmin).

### Wildcard Action Matching

- Policy with actions `["*"]` matches any action string. Verify it matches `users:list`,
  `roles:create`, `policies:delete`, etc.
- Policy with actions `["users:*"]` matches `users:list`, `users:read`, `users:create`,
  `users:update`, `users:delete`, `users:assign-roles`, `users:read-policies`.
- Policy with actions `["users:*"]` does NOT match `roles:list` or `policies:read`.
- Policy with actions `["*:read"]` matches `users:read`, `roles:read`, `policies:read`.
- Policy with actions `["*:read"]` does NOT match `users:list` or `roles:create`.
- Ensure `"users:*"` does not match `"users-admin:list"` (the `[^:]*` regex prevents
  crossing the colon boundary, but here there is no colon after "users" -- the match
  correctly fails because the pattern expects `users:` prefix).

### Condition Operators

- `$eq` with matching string values. Result: condition passes.
- `$eq` with dynamic value `$subject.id` matching `env.params.id`. Result: passes.
- `$eq` with non-matching values. Result: fails.
- `$ne` with different values. Result: passes.
- `$gt` with actual > expected (both numbers). Result: passes.
- `$gt` with non-number actual. Result: fails (type safety).
- `$gte` with actual == expected. Result: passes.
- `$lt` with actual < expected. Result: passes.
- `$lte` with actual == expected. Result: passes.
- `$in` with expected array containing actual. Result: passes.
- `$in` with expected not an array. Result: fails.
- `$nin` with expected array NOT containing actual. Result: passes.
- `$exists` true on a field that is present and not null. Result: passes.
- `$exists` false on a field that is null. Result: passes.
- `$exists` true on a field that is undefined. Result: fails.
- `$regex` with valid pattern matching actual string. Result: passes.
- `$regex` with invalid regex pattern. Result: fails (no crash, returns false).
- `$regex` with non-string actual. Result: fails.
- Unknown operator. Result: condition fails (returns false).

### Field Merging

- Two allow policies for the same action: fields `["a", "b"]` and fields `["b", "c"]`.
  Result: allowed, fields `["a", "b", "c"]`.
- One allow policy with fields `["a"]` and one with fields `null`. Result: allowed,
  fields `null` (unrestricted).
- Single allow policy with fields `null`. Result: unrestricted.
- Single allow policy with fields `["firstName", "lastName"]`. Result: response contains
  only `id`, `firstName`, `lastName` (id is always included by fieldFilter).

### Self-Access

- User reading own profile (`env.params.id` matches `subject.id`). Result: allowed by
  `self-profile-read` global policy.
- User updating own profile. Result: allowed, but `req.allowedFields` is
  `["firstName", "lastName", "email", "contactNo"]` (restricted by `self-profile-update`).
- User reading another user's profile without an explicit allow policy for `users:read`.
  Result: denied (self-access condition fails, no other allow matches).
- Admin reading another user's profile. Result: allowed by `superadmin-full-access`
  (no conditions, matches everything).

### Global vs Role-Specific Policies

- `deny-inactive-users` applies to all users, including admins. An inactive admin is
  denied despite having the superadmin-full-access policy, because deny overrides.
- `self-profile-read` applies to all authenticated users regardless of role.
- `superadmin-full-access` applies only to users with the Admin role.
- A user with a non-admin role and no other custom policies can still read their own
  profile (via global self-access policies).

### Cache Behavior

- First request for a role combination: cache miss, DB query, result cached.
- Second request for same role combination: cache hit, no DB query.
- After a policy is created/updated/deleted: version increments, next request is a cache
  miss (version component in key changed).
- Redis down: all requests fall through to DB queries. No errors surfaced to the client.
- `PERMISSION_CACHE_TTL` set to 0: caching disabled, every request queries the DB.

### Edge Cases

- Request to an unregistered route (resolveAction returns null). Result:
  `ForbiddenError("Unknown action")`.
- User with empty roles array. Result: `ForbiddenError("No roles assigned")` before
  policy evaluation.
- Policy with empty conditions array. Result: conditions always pass (no conditions to
  fail).
- Policy with empty actions array. Result: never matches any action (validated at model
  level to require at least one action, but the engine handles it gracefully).
- Multiple dynamic values in conditions: `{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }` -- both sides resolve from context.
- Deeply nested attribute path that does not exist. Result: resolves to `undefined`,
  condition likely fails.

---

## Extension Guide

### Adding a New Action

1. Add the constant to `src/config/actions.ts`:
   ```typescript
   export const ACTIONS = {
     // ...existing actions
     PAYROLL_CREATE: "payroll:create",
   } as const;
   ```

2. Add the route mapping to `src/config/actionMap.ts`:
   ```typescript
   const routes = [
     // ...existing routes
     { method: "POST", path: "/api/v1/payroll", action: ACTIONS.PAYROLL_CREATE },
   ];
   ```

3. Create or update policies to grant access to the new action. This can be done via the
   API (`POST /api/v1/policies`) or by adding to the seeder.

No code changes to the policy engine, authorize middleware, or cache are needed.

### Adding a New Context Attribute

1. Add the attribute to `CONTEXT_ATTRIBUTES` in `src/config/policySchema.ts`:
   ```typescript
   { path: "env.userAgent", type: "string", description: "Client user agent", category: "env" },
   ```

2. Ensure the value is populated in the authorize middleware's context building
   (`src/middlewares/authorize.ts`):
   ```typescript
   env: {
     // ...existing fields
     userAgent: req.headers["user-agent"],
   },
   ```

The policy engine's `resolveAttribute` function uses generic dot-path traversal, so it
will automatically resolve the new attribute without any changes.

### Adding a New Operator

1. Add to `OPERATORS` array in `src/config/policySchema.ts`:
   ```typescript
   { key: "$startsWith", description: "String starts with", valueType: "string" },
   ```

2. Add to the operator enum in the Zod validation schema
   (`src/validation/policyValidation.ts`).

3. Add to `conditionSchema` operator enum in `src/models/Policy.ts`:
   ```typescript
   enum: ["$eq", "$ne", ..., "$startsWith"],
   ```

4. Add the case to `evaluateCondition` in `src/lib/policyEngine.ts`:
   ```typescript
   case "$startsWith":
     return typeof actual === "string" && typeof expected === "string"
       && actual.startsWith(expected);
   ```

### Adding a New Condition Preset

Add to `CONDITION_PRESETS` in `src/config/policySchema.ts`:

```typescript
"ip-whitelist": {
  name: "IP Whitelist",
  description: "Only allows access from specified IP addresses",
  conditions: [
    { attribute: "env.ip", operator: "$in" as const, value: ["10.0.0.1", "10.0.0.2"] },
  ],
},
```

Presets are expanded via `expandPresets()` and returned by the schema endpoint.

### Adding a New System Policy

Add to the `policies` array in `src/seeders/policySeeder.ts`:

```typescript
{
  slug: "read-only-auditor",
  name: "Read-Only Auditor",
  description: "Allows read access to all resources",
  effect: "allow",
  actions: ["*:read", "*:list"],
  conditions: [],
  fields: null,
  priority: 50,
  isSystem: true,
  isGlobal: false,
  roles: auditorRole ? [auditorRole._id] : [],
},
```

Run `pnpm seed` to upsert. The seeder uses `bulkWrite` with upsert on the `slug` field,
so it is safe to run repeatedly.

---

## Related Modules

- [Authentication](./authentication.md) -- the `authenticate` middleware runs before
  `authorize`; it verifies the JWT and attaches `req.user`
- [Policy Management](./policy-management.md) -- CRUD operations for policies, including
  validation, soft-delete, and cache invalidation
- [Role Management](./role-management.md) -- roles serve as the grouping mechanism that
  links users to policies
- [Infrastructure](./infrastructure.md) -- Redis connection management, policy caching
  strategy, error handling middleware
