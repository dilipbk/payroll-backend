# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- **Dev server:** `pnpm dev` (runs with nodemon + Node v24 native TS, auto-restart on file changes)
- **Production:** `pnpm start` (`node ./src/server.ts` — Node v24 strips types natively)
- **Seed database:** `pnpm seed` (permissions -> groups -> roles -> users)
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
- **Types** (`src/types/`): Shared types (`PaginationMeta`, `PaginatedResult<T>`, `ValidationSchema`, `HttpMethod`, `PermissionDefinition`) + Express `req.user` declaration merging

### Request Pipeline (`src/app.ts`)
1. `helmet()` -> `cors(corsOptions)` -> `apiLimiter` -> `express.json()` -> `morgan` (via Winston)
2. **Public routes:** `/api/v1/auth` (login, register, refresh-token) — `authLimiter` applied
3. **Protected routes:** `/api/v1/{users,roles,permissions,groups}` — `authenticate` -> `authorize` middleware

### Auth System (Dual JWT)
- **authenticate** (`src/middlewares/authenticate.ts`): Verifies access token, attaches typed `req.user` (`UserDocument`)
- **authorize** (`src/middlewares/authorize.ts`): Populates User -> Roles -> Groups -> Permissions, matches against current route+method using `path-to-regexp`
- **authService** (`src/services/authService.ts`): Generates access/refresh tokens, handles login/register/refresh/logout
- Access token: short-lived (default 15m), signed with `JWT_ACCESS_SECRET`
- Refresh token: longer-lived (default 7d), stored in DB, rotated on every refresh

### RBAC Data Model
- **Permission** (`IPermission`): `slug`, `name`, `route`, `method: HttpMethod` — compound unique index `{route, method}`
- **Group** (`IGroup`): Named set of Permission refs (e.g., "Full Access")
- **Role** (`IRole`): Has `groups[]` (Group refs) + `permissions[]` (direct Permission refs for overrides), `isSystem` flag
- **User** (`IUser` + `IUserMethods` + `IUserVirtuals`): Has `roles[]` (Role refs), `password` with `select: false`, soft delete via `deletedAt`

### Error Handling
- Custom error classes in `src/errors/`: `AppError`, `ValidationError`, `NotFoundError`, `UnauthorizedError`, `ForbiddenError`, `ConflictError`
- `asyncHandler` (`src/lib/asyncHandler.ts`): Wraps typed async handlers, catches rejections -> `next()`
- Centralized error handler (`src/middlewares/errorHandler.ts`): Handles Mongoose, JWT, Zod, custom errors
- Response format: `{ success: true, message, data, meta? }` or `{ success: false, message, errors? }`

### Seeders (`src/seeders/`)
Run via `pnpm seed`. All are idempotent (upsert logic). Order:
1. `permissionSeeder` — bulk upserts from `src/config/permissions.ts`
2. `groupSeeder` — creates "Full Access" group with all permissions
3. `roleSeeder` — creates Admin role (isSystem) with Full Access group
4. `userSeeder` — creates admin user with password from `ADMIN_DEFAULT_PASSWORD` env var

### Adding a New Entity (Checklist)
1. Model in `src/models/` — define `I{Entity}` interface + `{Entity}Document` type, schema with `timestamps: true`, `toJSON` transform
2. Repository in `src/repositories/` — `class {Entity}Repository extends BaseRepository<I{Entity}>`
3. Service in `src/services/` — throw error classes, not raw errors
4. Controller in `src/controllers/` — wrap in `asyncHandler`, use `sendSuccess`/`sendCreated`, cast `req.params.id as string`
5. Validation in `src/validation/` — Zod schemas with `as const`, export inferred types via `z.infer<>`
6. Routes in `src/routes/` — apply `validate` middleware per route
7. Mount in `src/routes/index.ts` — with `authenticate` + `authorize` for protected routes
8. Add permissions to `src/config/permissions.ts` and re-seed
