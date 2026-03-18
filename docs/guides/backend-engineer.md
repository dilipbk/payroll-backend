# Backend Engineer Guide

A technical guide for backend engineers working on the Payroll Backend system. This guide assumes fluency with Node.js, Express, Mongoose, and TypeScript.

---

## Table of Contents

1. [Quick Start](#1-quick-start)
2. [Technology Stack](#2-technology-stack)
3. [Architecture Overview](#3-architecture-overview)
4. [Module Index](#4-module-index)
5. [Code Conventions](#5-code-conventions)
6. [Adding a New Entity (Checklist)](#6-adding-a-new-entity-checklist)
7. [Adding Actions and Policies](#7-adding-actions-and-policies)
8. [Deployment](#8-deployment)

---

## 1. Quick Start

```bash
git clone <repo>
cp .env.example .env
# Fill in the following required environment variables:
#   MONGODB_URI        — your MongoDB connection string
#   JWT_ACCESS_SECRET  — minimum 32 characters
#   JWT_REFRESH_SECRET — minimum 32 characters
pnpm install
pnpm seed          # creates admin role, 4 system policies, admin user
pnpm dev           # starts with nodemon + Node v24 type stripping
```

### Available Commands

| Command | Description |
|---|---|
| `pnpm dev` | Start dev server with nodemon, auto-restarts on file changes |
| `pnpm start` | Production start (`node ./src/server.ts`) |
| `pnpm seed` | Seed database: roles, then policies, then users (idempotent) |
| `pnpm typecheck` | Run `tsc --noEmit` for type checking only |
| `pnpm lint` | Run ESLint |
| `pnpm lint:fix` | Run ESLint with auto-fix |
| `pnpm format` | Run Prettier |
| `pnpm test` | Run Jest + Supertest test suite |

### Environment Variables

Required:

| Variable | Description |
|---|---|
| `MONGODB_URI` | MongoDB connection string |
| `JWT_ACCESS_SECRET` | Secret for signing access tokens (min 32 chars) |
| `JWT_REFRESH_SECRET` | Secret for signing refresh tokens (min 32 chars) |

Optional:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8080` | Server port |
| `DB_NAME` | `payroll_db` | MongoDB database name |
| `CORS_ORIGINS` | — | Comma-separated allowed origins |
| `LOG_LEVEL` | — | Winston log level |
| `ADMIN_DEFAULT_PASSWORD` | — | Password for the seeded admin user |

Environment variables are validated via Zod on startup (`src/config/env.ts`). The app exits immediately if any required variable is missing or invalid.

---

## 2. Technology Stack

### Runtime

- **Node v24** with built-in type stripping — runs `.ts` files directly with no build step, no `tsx`, no transpilation
- **TypeScript** is a dev-only dependency, used exclusively for `tsc --noEmit` type checking and ESLint parsing; it is never used at runtime
- **ES modules** (`"type": "module"`) — all imports use `import`/`export` syntax with `.ts` extensions required in import paths
- **`import type`** is required for type-only imports (`verbatimModuleSyntax` is enforced by `tsconfig.json`)
- **No enums** — use `as const` objects instead; this is a Node type stripping limitation since enums require runtime code generation
- **pnpm** as the package manager

### Core Dependencies

| Package | Purpose |
|---|---|
| `express` (v5) | HTTP framework |
| `mongoose` (v8) | MongoDB ODM |
| `jsonwebtoken` | JWT generation and verification |
| `bcryptjs` | Password hashing |
| `zod` | Request validation and schema definition |
| `winston` | Structured logging |
| `ioredis` | Redis client for policy caching |
| `helmet` | Security headers |
| `cors` | Cross-origin resource sharing |
| `express-rate-limit` | Rate limiting |
| `rate-limit-redis` | Redis-backed rate limit store |
| `morgan` | HTTP request logging (piped to Winston) |
| `path-to-regexp` | Route pattern matching for action map |

### Why No Build Step?

Node v24 strips TypeScript type annotations at the source level before execution. This means:

- No `tsc` compilation, no `tsx` wrapper, no `ts-node`
- `.ts` files are the source of truth at runtime
- `tsconfig.json` has `noEmit: true` and `erasableSyntaxOnly: true`
- Syntax that requires code generation (enums, parameter properties, legacy decorators) is forbidden
- Type checking is a separate, optional step (`pnpm typecheck`)

---

## 3. Architecture Overview

### Layered Pattern

```
Routes  ->  Controllers  ->  Services  ->  Repositories  ->  Models (Mongoose)
```

Each layer has a single responsibility:

| Layer | Location | Responsibility |
|---|---|---|
| **Routes** | `src/routes/` | Express routers, mounted under `/api/v1` prefix. Define HTTP verbs, paths, and middleware chains. |
| **Controllers** | `src/controllers/` | Request/response handling. Wrapped in `asyncHandler` — no try/catch needed. Extract params, call services, send responses. |
| **Services** | `src/services/` | Business logic. Throw custom error classes. Orchestrate repository calls. Handle complex operations. |
| **Repositories** | `src/repositories/` | Data access layer. All extend `BaseRepository<T>` with typed CRUD and pagination methods. |
| **Models** | `src/models/` | Mongoose schemas with `timestamps: true` and `toJSON` transforms. Each exports `I{Entity}` interface and `{Entity}Document` type. |

### Request Lifecycle

The full request lifecycle from HTTP request to response follows this pipeline:

#### Stage 1: Global Middleware (app.ts)

```
helmet()  ->  cors(corsOptions)  ->  globalLimiter  ->  express.json({ limit: "10kb" })  ->  morgan (-> Winston)
```

1. **helmet()** — sets security-related HTTP headers
2. **cors(corsOptions)** — validates origin against allowed list
3. **globalLimiter** — applies global rate limit to all requests
4. **express.json({ limit: "10kb" })** — parses JSON bodies with a 10KB size limit
5. **morgan** — logs HTTP requests, piped through Winston for structured output

#### Stage 2: Route Matching

All routes are mounted under the `/api/v1` prefix.

#### Stage 3: Public Routes

Public routes under `/api/v1/auth` do not require authentication:

| Endpoint | Rate Limiter | Middleware |
|---|---|---|
| `POST /auth/login` | `authLimiter` | validate |
| `POST /auth/register` | `authLimiter` | validate |
| `POST /auth/refresh-token` | `refreshLimiter` | validate |
| `POST /auth/logout` | — | authenticate |
| `GET /auth/me` | — | authenticate |

#### Stage 4: Protected Routes

Protected routes go through the full middleware chain:

```
authenticate  ->  authorize  ->  userReadLimiter / userWriteLimiter  ->  route-specific middleware  ->  controller
```

1. **authenticate** — verifies the access token from the `Authorization` header, attaches typed `req.user` (full `UserDocument`)
2. **authorize** — resolves the action from the route via `actionMap`, loads policies (cache-first from Redis), evaluates via `policyEngine`, attaches `req.allowedFields` and `req.matchedAction`
3. **userReadLimiter / userWriteLimiter** — per-user rate limits for read and write operations
4. **route-specific middleware** — validation (`validate()`), etc.
5. **controller** — handles the request, calls services, sends response

#### Middleware Pipeline Summary

From `app.ts`:
```
helmet -> cors -> globalLimiter -> json parser -> morgan -> routes -> notFoundHandler -> errorHandler
```

From `routes/index.ts`:
```
/auth       -> authRoutes (public, with authLimiter/refreshLimiter)
/users      -> authenticate -> authorize -> userReadLimiter/userWriteLimiter -> userRoutes
/roles      -> authenticate -> authorize -> userReadLimiter/userWriteLimiter -> roleRoutes
/policies   -> authenticate -> authorize -> userReadLimiter/userWriteLimiter -> policyRoutes
```

### ABAC (Attribute-Based Access Control)

The system uses ABAC for authorization, replacing traditional RBAC. The flow is:

```
User  ->  Roles  ->  Policies  ->  Actions
```

Key components:

| Component | Location | Purpose |
|---|---|---|
| **Action Registry** | `src/config/actions.ts` | Flat string constants in `resource:action` format. Adding an action = adding one line. |
| **Action Map** | `src/config/actionMap.ts` | Static `"METHOD /path"` to action key mapping. Compiled once at module load via `path-to-regexp`. |
| **Policy Model** | `src/models/Policy.ts` | Defines effect (allow/deny), actions (with wildcard support), conditions, fields, roles, priority, isGlobal, isSystem. |
| **Policy Engine** | `src/lib/policyEngine.ts` | Pure functions, zero I/O. Deny-overrides algorithm: deny policies short-circuit, allow policies merge fields. |
| **Policy Cache** | `src/services/policyCacheService.ts` | Versioned Redis cache. Uses `INCR abac:version` instead of SCAN-based invalidation. O(1) invalidation. |
| **Field Filter** | `src/lib/fieldFilter.ts` | Filters response data based on `req.allowedFields` set by the authorize middleware. |

#### Wildcard Support

Actions support three wildcard patterns:

| Pattern | Matches |
|---|---|
| `"*"` | Everything — all actions across all resources |
| `"users:*"` | All user actions (read, create, update, delete, etc.) |
| `"*:read"` | All read actions across all resources |

#### Policy Conditions

Conditions use attribute-operator-value triples:

| Operator | Description |
|---|---|
| `$eq` | Equal to |
| `$ne` | Not equal to |
| `$gt` | Greater than |
| `$gte` | Greater than or equal to |
| `$lt` | Less than |
| `$lte` | Less than or equal to |
| `$in` | In array |
| `$nin` | Not in array |
| `$exists` | Attribute exists |
| `$regex` | Regular expression match |

Dynamic value resolution: `"$subject.id"` resolves to the requesting user's ID at evaluation time.

Context attributes available in conditions:

| Prefix | Source | Example |
|---|---|---|
| `subject.*` | Requesting user | `subject.id`, `subject.isActive` |
| `resource.*` | Target entity | `resource.id`, `resource.createdBy` |
| `env.*` | Request metadata | `env.params.id`, `env.ip`, `env.method` |

#### Deny-Overrides Algorithm

The policy engine uses a deny-overrides evaluation strategy:

1. Collect all applicable policies (from user's roles + global policies)
2. Sort by priority (highest first)
3. Evaluate conditions against the request context
4. If ANY matching deny policy exists, access is denied (short-circuit)
5. If at least one allow policy matches, access is granted
6. If no policies match, access is denied (implicit deny)
7. Allow policies merge their `fields` arrays — the user sees the union of all allowed fields

### Error Handling

The error handling chain works as follows:

1. **Custom error classes** (`src/errors/`): `AppError`, `ValidationError`, `NotFoundError`, `UnauthorizedError`, `ForbiddenError`, `ConflictError`
2. **asyncHandler** (`src/lib/asyncHandler.ts`): Wraps typed async controller functions, catches promise rejections and forwards to `next()`
3. **Centralized error handler** (`src/middlewares/errorHandler.ts`): Handles Mongoose errors, JWT errors, Zod errors, and custom errors. Formats them into a consistent response.

Response format is always consistent:

Success:
```json
{
  "success": true,
  "message": "Users retrieved successfully",
  "data": [...],
  "meta": { "page": 1, "limit": 10, "total": 42, "totalPages": 5 }
}
```

Error:
```json
{
  "success": false,
  "message": "User not found",
  "errors": [...]
}
```

---

## 4. Module Index

Detailed documentation for each module is available in the `docs/modules/` directory:

| Module | File | Description |
|---|---|---|
| [Authentication](../modules/authentication.md) | `authentication.md` | JWT dual-token auth, login/register flow, token rotation, account lockout, password hashing |
| [User Management](../modules/user-management.md) | `user-management.md` | User CRUD operations, role assignment, soft delete, profile access |
| [Role Management](../modules/role-management.md) | `role-management.md` | Role CRUD operations, policy assignment, system role protection |
| [Policy Management](../modules/policy-management.md) | `policy-management.md` | Policy CRUD operations, schema endpoint for dynamic UI generation |
| [ABAC Engine](../modules/abac-engine.md) | `abac-engine.md` | Policy engine internals, action registry, wildcard matching, condition evaluation |
| [Rate Limiting](../modules/rate-limiting.md) | `rate-limiting.md` | 6-tier rate limiting strategy, Redis-backed stores, per-endpoint configuration |
| [Audit Logging](../modules/audit-logging.md) | `audit-logging.md` | Fire-and-forget audit trail, structured logging, request tracking |
| [Infrastructure](../modules/infrastructure.md) | `infrastructure.md` | Error classes, validation framework, BaseRepository, seeding, Redis caching |

Each module doc covers:
- Purpose and scope
- API endpoints (request/response examples)
- Implementation details
- Key decisions and trade-offs
- Related source files

---

## 5. Code Conventions

### Controllers

- Always wrap handler functions in `asyncHandler` — this catches promise rejections and forwards them to the error handler, eliminating the need for try/catch blocks
- Use response helpers: `sendSuccess` for 200 responses, `sendCreated` for 201 responses, `sendNoContent` for 204 responses
- Cast `req.params.id as string` — Express v5 types params as `string | string[]`, but route definitions guarantee a single string
- Controllers should be thin: extract input, call a service method, send the response
- Never put business logic in controllers

```typescript
// Pattern for every controller method
const getUser = asyncHandler(async (req, res) => {
  const user = await userService.getUserById(req.params.id as string);
  sendSuccess(res, 'User retrieved successfully', user);
});
```

### Services

- This is where business logic lives
- Throw custom error classes — never throw raw `Error` objects:
  - `NotFoundError` — resource doesn't exist (404)
  - `ConflictError` — duplicate key, already exists (409)
  - `ValidationError` — business rule violation (400)
  - `UnauthorizedError` — authentication failure (401)
  - `ForbiddenError` — authorization failure (403)
- Services call repositories for data access, never access Mongoose models directly
- Services may call other services for cross-domain operations

### Repositories

- All repositories extend `BaseRepository<T>` which provides typed CRUD and pagination out of the box
- `BaseRepository` methods: `findById`, `findOne`, `findAll`, `findPaginated`, `create`, `updateById`, `softDeleteById`, `restore`, `countDocuments`
- `findPaginated` returns `PaginatedResult<HydratedDocument<T>>` with `data` and `meta` (page, limit, total, totalPages)
- Add entity-specific query methods as needed (e.g., `findByEmail`, `findBySlug`)
- Repositories deal with Mongoose queries — filters, projections, population

### Validation

- Define Zod schemas with `as const` for full type inference
- Apply validation via the `validate()` middleware factory from `src/validation/common.ts`
- Export inferred TypeScript types via `z.infer<typeof schema>`:

```typescript
export const createUserSchema = {
  body: z.object({
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    email: z.string().email(),
    // ...
  }),
} as const;

export type CreateUserBody = z.infer<typeof createUserSchema.body>;
```

- The `validate()` middleware accepts a schema object with optional `body`, `query`, and `params` keys
- Validation errors are caught by the error handler and returned as structured error responses

### Models

- Every model schema uses `timestamps: true` for automatic `createdAt` and `updatedAt` fields
- Every model has a `toJSON` transform that converts `_id` to `id` and removes `__v`
- Each model file exports:
  - `I{Entity}` — the plain interface describing the document shape
  - `{Entity}Document` — the Mongoose hydrated document type (includes Mongoose methods)
- Fields like `password` and `refreshToken` use `select: false` to exclude them from queries by default

### Imports

- Always use `.ts` extensions in import paths:
  ```typescript
  import { UserService } from '../services/userService.ts';
  ```
- Use `import type` for type-only imports (enforced by `verbatimModuleSyntax`):
  ```typescript
  import type { IUser } from '../models/User.ts';
  ```
- This is not optional — the TypeScript compiler and Node runtime both require it

### Response Format

Every API response follows a consistent structure:

| Field | Type | Present | Description |
|---|---|---|---|
| `success` | `boolean` | Always | `true` for 2xx, `false` for 4xx/5xx |
| `message` | `string` | Always | Human-readable description |
| `data` | `any` | On success | Response payload |
| `meta` | `object` | On paginated responses | Pagination metadata |
| `errors` | `array` | On validation errors | Field-level error details |

### Naming

- **Files**: camelCase (`userService.ts`, `authController.ts`)
- **Variables/functions**: camelCase (`getUserById`, `isActive`)
- **Classes**: PascalCase (`UserRepository`, `NotFoundError`)
- **Interfaces**: PascalCase with `I` prefix (`IUser`, `IRole`, `IPolicy`)
- **Document types**: PascalCase with `Document` suffix (`UserDocument`, `RoleDocument`)
- **Constants**: camelCase for action strings (`users:read`), UPPER_SNAKE_CASE for env vars
- **Database fields**: camelCase (`firstName`, `lastName`, `isActive`, `createdAt`)

---

## 6. Adding a New Entity (Checklist)

When adding a new resource (e.g., "Department"), follow these steps in order. Each step links to the relevant module documentation for detailed guidance.

### Step 1: Model

Create `src/models/Department.ts`:

- Define the `IDepartment` interface with all fields
- Define the `DepartmentDocument` type as `HydratedDocument<IDepartment>`
- Create the Mongoose schema with `timestamps: true`
- Add a `toJSON` transform that maps `_id` to `id` and removes `__v`
- Export the model, interface, and document type

See: [Infrastructure module](../modules/infrastructure.md) for BaseRepository patterns.

### Step 2: Repository

Create `src/repositories/departmentRepository.ts`:

- Create a class extending `BaseRepository<IDepartment>`
- Pass the model to the `super()` constructor
- Add any entity-specific query methods (e.g., `findByName`)
- Export a singleton instance

See: [Infrastructure module](../modules/infrastructure.md) for BaseRepository API.

### Step 3: Service

Create `src/services/departmentService.ts`:

- Implement business logic methods (create, getById, getAll, update, delete)
- Throw custom error classes: `NotFoundError` when entity doesn't exist, `ConflictError` for duplicates
- Call repository methods for data access
- Export a singleton instance or class

See: [User Management](../modules/user-management.md) or [Role Management](../modules/role-management.md) for service patterns.

### Step 4: Controller

Create `src/controllers/departmentController.ts`:

- Wrap each handler in `asyncHandler`
- Use `sendSuccess`, `sendCreated`, `sendNoContent` response helpers
- Cast `req.params.id as string`
- Keep controllers thin — delegate to service

See: [User Management](../modules/user-management.md) for controller patterns.

### Step 5: Validation

Create `src/validation/departmentValidation.ts`:

- Define Zod schemas with `as const` for each endpoint (create, update, getById, list)
- Export inferred types via `z.infer<>`
- Include `params` schemas for ID validation where needed
- Include `query` schemas for pagination/filtering where needed

See: [Infrastructure module](../modules/infrastructure.md) for validation framework details.

### Step 6: Routes

Create `src/routes/departmentRoutes.ts`:

- Define Express router with all CRUD endpoints
- Apply `validate()` middleware per route
- Follow RESTful conventions: `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`

See: [Rate Limiting module](../modules/rate-limiting.md) for rate limiter application.

### Step 7: Mount Routes

Update `src/routes/index.ts`:

- Import the department router
- Mount under `/departments` with `authenticate` and `authorize` middleware
- Apply `userReadLimiter` and `userWriteLimiter` as appropriate

### Step 8: Register Actions

Update `src/config/actions.ts`:

- Add action constants for the new resource:
  ```typescript
  'departments:read',
  'departments:read-single',
  'departments:create',
  'departments:update',
  'departments:delete',
  ```

See: [ABAC Engine module](../modules/abac-engine.md) for action naming conventions.

### Step 9: Map Routes to Actions

Update `src/config/actionMap.ts`:

- Add entries mapping HTTP method + path to action constants:
  ```typescript
  { method: 'GET', path: '/api/v1/departments', action: 'departments:read' },
  { method: 'GET', path: '/api/v1/departments/:id', action: 'departments:read-single' },
  { method: 'POST', path: '/api/v1/departments', action: 'departments:create' },
  { method: 'PUT', path: '/api/v1/departments/:id', action: 'departments:update' },
  { method: 'DELETE', path: '/api/v1/departments/:id', action: 'departments:delete' },
  ```

See: [ABAC Engine module](../modules/abac-engine.md) for action map compilation.

### Step 10: Create Policies

Grant access to the new actions by creating policies:

- Via API: `POST /api/v1/policies` with effect, actions, and roles
- Via seeder: add to `src/seeders/policySeeder.ts` for system-level policies

The Admin role's `superadmin-full-access` policy uses a wildcard (`*`) and will automatically cover new actions. For other roles, you must explicitly create policies.

See: [Policy Management module](../modules/policy-management.md) for policy creation.

---

## 7. Adding Actions and Policies

### Step 1: Define the Action

Open `src/config/actions.ts` and add a new action constant. Actions follow the `resource:action` naming format:

```typescript
// Existing actions
'users:read',
'users:create',
// ...

// Add your new action
'departments:read',
```

The action registry is a flat list of string constants. There is no database table, no API endpoint — just source code. This makes actions easy to discover, grep, and refactor.

### Step 2: Map Route to Action

Open `src/config/actionMap.ts` and add an entry mapping the HTTP method and path to the action:

```typescript
{ method: 'GET', path: '/api/v1/departments', action: 'departments:read' },
```

The action map is compiled once at module load time using `path-to-regexp`. This means:

- Path parameters (`:id`) are supported
- The mapping is static and performant
- Changes require a server restart

### Step 3: Create a Policy

Policies connect actions to roles. You have two options:

**Option A: Via API**

```
POST /api/v1/policies
{
  "name": "HR Department Access",
  "effect": "allow",
  "actions": ["departments:read", "departments:create", "departments:update"],
  "roles": ["<hr-manager-role-id>"],
  "priority": 100
}
```

**Option B: Via Seeder**

Add to `src/seeders/policySeeder.ts` for policies that should exist on every deployment:

```typescript
{
  name: 'HR Department Access',
  slug: 'hr-department-access',
  effect: 'allow',
  actions: ['departments:read', 'departments:create', 'departments:update'],
  roles: [hrManagerRole._id],
  priority: 100,
  isSystem: true,
}
```

### Adding Conditions to Policies

Conditions restrict when a policy applies:

```json
{
  "conditions": [
    {
      "attribute": "env.params.id",
      "operator": "$eq",
      "value": "$subject.id"
    }
  ]
}
```

This condition means: "only when the requested resource ID matches the user's own ID" — effectively a self-access restriction.

### Adding Field Restrictions

Field restrictions limit which fields the policy grants access to:

```json
{
  "fields": ["firstName", "lastName", "email", "contactNumber"]
}
```

When multiple allow policies match, their fields arrays are merged (union). The `req.allowedFields` on the request reflects the combined set.

### Wildcard Policies

The admin `superadmin-full-access` policy uses `"actions": ["*"]` which matches every action. When you add new actions, admin access is automatic.

For resource-level wildcards:
- `"departments:*"` — all department actions
- `"*:read"` — all read actions across all resources

---

## 8. Deployment

### Docker

The project includes a `docker-compose.yml` that runs the full stack:

```bash
docker-compose up
```

This starts:
- **App** — the Node.js application
- **MongoDB 7** — database
- **Redis 7** — policy cache

### Production

```bash
pnpm start    # runs: node ./src/server.ts
```

Node v24 runs the TypeScript source directly — no compilation step is needed before deployment.

### Graceful Shutdown

The application listens for `SIGTERM` and performs a graceful shutdown:
- Stops accepting new connections
- Closes existing connections
- Disconnects from MongoDB
- Disconnects from Redis

### Pre-Deployment Checks

Run these before deploying:

```bash
pnpm typecheck    # tsc --noEmit — catches type errors without emitting files
pnpm lint         # ESLint — catches code quality issues
pnpm test         # Jest + Supertest — runs the test suite
```

### Environment Configuration

See [Environment Variables reference](../references/environment-variables.md) for the complete list of configuration options.

Key production considerations:
- Set `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` to strong, unique values (minimum 32 characters each)
- Configure `CORS_ORIGINS` to restrict allowed origins
- Set `LOG_LEVEL` appropriately (e.g., `warn` or `error` for production)
- Ensure `MONGODB_URI` points to a replica set for production reliability
- Ensure Redis is available for policy caching

### Infrastructure Requirements

| Service | Version | Purpose |
|---|---|---|
| Node.js | >= 24 | Runtime with built-in TypeScript type stripping |
| MongoDB | >= 7 | Primary database |
| Redis | >= 7 | Policy cache, rate limit store |

### Monitoring

- **Health**: The server logs startup confirmation with port number
- **Requests**: Morgan logs every HTTP request through Winston
- **Errors**: All errors are caught by the centralized error handler and logged via Winston
- **Audit**: Every authenticated action is logged to the audit trail (see [Audit Logging module](../modules/audit-logging.md))
