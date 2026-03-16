# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- **Dev server:** `pnpm dev` (runs with nodemon + Node v24 native TS, auto-restart on file changes)
- **Production:** `pnpm start` (`node ./src/server.ts` — Node v24 strips types natively)
- **Seed database:** `pnpm seed` (roles -> policies -> users)
- **Type check:** `pnpm typecheck` (`tsc --noEmit` — type checking only, no build step)
- **Lint:** `pnpm lint` / `pnpm lint:fix`
- **Format:** `pnpm format`
- **Test:** `pnpm test` (Jest + Supertest)
- **Docker:** `docker-compose up` (app + MongoDB)

## Environment

- **TypeScript** with Node v24 built-in type stripping — no build step, no `tsx`, `node` runs `.ts` directly
- ES modules (`"type": "module"`) — all imports use `import`/`export`, `.ts` extensions required in import paths
- `import type` is **required** for type-only imports (`verbatimModuleSyntax` enforced)
- No `enum`s — use `as const` objects instead (Node type stripping limitation)
- Node >= 24, pnpm as package manager
- `typescript` is a dev-only dependency (for `tsc --noEmit` type checking + ESLint parsing, never used at runtime)
- Env validation via Zod on startup (`src/config/env.ts`) — app exits immediately if vars are invalid
- Copy `.env.example` to `.env` and fill in values
- Required env vars: `MONGODB_URI`, `JWT_ACCESS_SECRET` (min 32 chars), `JWT_REFRESH_SECRET` (min 32 chars)
- Optional: `PORT` (8080), `DB_NAME` (payroll_db), `CORS_ORIGINS`, `LOG_LEVEL`, `ADMIN_DEFAULT_PASSWORD`

## Architecture

### Layered Pattern
Routes -> Controllers -> Services -> Repositories -> Models (Mongoose)

- **Routes** (`src/routes/`): Express routers, mounted under `/api/v1` prefix
- **Controllers** (`src/controllers/`): Request/response handling via `asyncHandler` wrapper — no try/catch
- **Services** (`src/services/`): Business logic, throws custom error classes
- **Repositories** (`src/repositories/`): Data access layer, all extend `BaseRepository<T>` with typed CRUD + pagination
- **Models** (`src/models/`): Mongoose schemas with `timestamps: true`, `toJSON` transforms `_id` to `id`. Each exports `I{Entity}` interface + `{Entity}Document` type
- **Validation** (`src/validation/`): Zod schemas with `as const`, applied via `validate()` middleware factory. Exports inferred types via `z.infer<>`
- **Types** (`src/types/`): Shared types (`PaginationMeta`, `PaginatedResult<T>`, `ValidationSchema`, ABAC types) + Express `req.user` declaration merging

### Request Pipeline (`src/app.ts`)
1. `helmet()` -> `cors(corsOptions)` -> `apiLimiter` -> `express.json()` -> `morgan` (via Winston)
2. **Public routes:** `/api/v1/auth` (login, register, refresh-token) — `authLimiter` applied
3. **Protected routes:** `/api/v1/{users,roles,policies}` — `authenticate` -> `authorize` middleware

### Auth System (Dual JWT + ABAC)
- **authenticate** (`src/middlewares/authenticate.ts`): Verifies access token, attaches typed `req.user` (`UserDocument`)
- **authorize** (`src/middlewares/authorize.ts`): Resolves action from route via `actionMap`, loads policies (cache-first), evaluates via `policyEngine`. Attaches `req.allowedFields` and `req.matchedAction`
- **authService** (`src/services/authService.ts`): Generates access/refresh tokens, handles login/register/refresh/logout
- Access token: short-lived (default 15m), signed with `JWT_ACCESS_SECRET`
- Refresh token: longer-lived (default 7d), stored in DB, rotated on every refresh

### ABAC (Attribute-Based Access Control)
- **Action Registry** (`src/config/actions.ts`): Flat string constants in `resource:action` format. No DB, no routes. Adding a new action = add one line
- **Action Map** (`src/config/actionMap.ts`): Static `"METHOD /path"` -> action key mapping, compiled once at module load via `path-to-regexp`
- **Policy Model** (`src/models/Policy.ts`): `effect` (allow/deny), `actions` (string[] with wildcard support), `conditions` (attribute-operator-value), `fields` (field-level access), `roles` (ObjectId refs), `priority`, `isGlobal`, `isSystem`
- **Policy Engine** (`src/lib/policyEngine.ts`): Pure functions, zero I/O. Deny-overrides algorithm: deny policies short-circuit, allow policies merge fields
- **Policy Cache** (`src/services/policyCacheService.ts`): Versioned Redis cache — `INCR abac:version` instead of SCAN-based invalidation. O(1) invalidation
- **Field Filter** (`src/lib/fieldFilter.ts`): Utility for filtering response data based on `req.allowedFields`
- **Role** (`IRole`): `name`, `slug`, `description`, `isSystem` flag. Policies reference roles (inverted relationship)
- **User** (`IUser`): Has `roles[]` (Role refs). Self-access handled by global policy conditions, not special middleware

### Wildcard Support in Actions
- `"*"` matches everything
- `"users:*"` matches all user actions
- `"*:read"` matches all read actions across resources

### Policy Conditions
- Operators: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$exists`, `$regex`
- Dynamic value resolution: `"$subject.id"` resolves to the requesting user's ID at evaluation time
- Context attributes: `subject.*` (user), `resource.*` (target entity), `env.*` (request metadata including `env.params.id`)

### Error Handling
- Custom error classes in `src/errors/`: `AppError`, `ValidationError`, `NotFoundError`, `UnauthorizedError`, `ForbiddenError`, `ConflictError`
- `asyncHandler` (`src/lib/asyncHandler.ts`): Wraps typed async handlers, catches rejections -> `next()`
- Centralized error handler (`src/middlewares/errorHandler.ts`): Handles Mongoose, JWT, Zod, custom errors
- Response format: `{ success: true, message, data, meta? }` or `{ success: false, message, errors? }`

### Seeders (`src/seeders/`)
Run via `pnpm seed`. All are idempotent (upsert logic). Order:
1. `roleSeeder` — creates Admin role (isSystem)
2. `policySeeder` — creates system policies: superadmin-full-access, self-profile-read, self-profile-update, deny-inactive-users
3. `userSeeder` — creates admin user with password from `ADMIN_DEFAULT_PASSWORD` env var

### Adding a New Entity (Checklist)
1. Model in `src/models/` — define `I{Entity}` interface + `{Entity}Document` type, schema with `timestamps: true`, `toJSON` transform
2. Repository in `src/repositories/` — `class {Entity}Repository extends BaseRepository<I{Entity}>`
3. Service in `src/services/` — throw error classes, not raw errors
4. Controller in `src/controllers/` — wrap in `asyncHandler`, use `sendSuccess`/`sendCreated`, cast `req.params.id as string`
5. Validation in `src/validation/` — Zod schemas with `as const`, export inferred types via `z.infer<>`
6. Routes in `src/routes/` — apply `validate` middleware per route
7. Mount in `src/routes/index.ts` — with `authenticate` + `authorize` for protected routes
8. Add actions to `src/config/actions.ts` and route mappings to `src/config/actionMap.ts`
9. Create policies via API or seeder to grant access to the new actions
