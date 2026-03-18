# Infrastructure Module

## Table of Contents

- [Overview](#overview)
- [Error Handling](#error-handling)
  - [Architecture](#architecture)
  - [Business Rules](#business-rules)
  - [Test Scenarios](#test-scenarios)
- [Validation](#validation)
  - [Architecture](#architecture-1)
  - [Business Rules](#business-rules-1)
  - [Test Scenarios](#test-scenarios-1)
- [Data Access (BaseRepository)](#data-access-baserepository)
  - [Architecture](#architecture-2)
  - [Business Rules](#business-rules-2)
  - [Test Scenarios](#test-scenarios-2)
- [Database Seeding](#database-seeding)
  - [Architecture](#architecture-3)
  - [Business Rules](#business-rules-3)
  - [Test Scenarios](#test-scenarios-3)
- [Token Blacklisting](#token-blacklisting)
  - [Architecture](#architecture-4)
  - [Business Rules](#business-rules-4)
  - [Test Scenarios](#test-scenarios-4)
- [Policy Caching](#policy-caching)
  - [Architecture](#architecture-5)
  - [Business Rules](#business-rules-5)
  - [Test Scenarios](#test-scenarios-5)
- [Related Modules](#related-modules)

---

## Overview

The infrastructure module covers the cross-cutting concerns that support all other modules in the
payroll backend. These are tightly coupled utilities and patterns that are individually too small
for standalone documentation but collectively form the foundation that every feature depends on.

This document covers six concerns:

1. **Error Handling** -- Custom error hierarchy, centralized error handler, async wrapper, and
   response helpers that enforce a consistent API response envelope.
2. **Validation** -- Zod-based request validation with a middleware factory, shared primitives,
   and per-resource schema definitions.
3. **Data Access (BaseRepository)** -- Generic CRUD and pagination layer that all entity
   repositories extend, including soft delete support.
4. **Database Seeding** -- Idempotent seeders that bootstrap roles, policies, and the initial
   admin user.
5. **Token Blacklisting** -- Redis-based JTI blacklist for invalidating access tokens on logout.
6. **Policy Caching** -- Versioned Redis cache for ABAC policies with O(1) invalidation.

Key source paths:

| Concern            | Primary Files                                                        |
| ------------------ | -------------------------------------------------------------------- |
| Error Handling     | `src/errors/AppError.ts`, `src/middlewares/errorHandler.ts`          |
| Async Handler      | `src/lib/asyncHandler.ts`                                            |
| Response Helpers   | `src/lib/response.ts`                                                |
| Validation         | `src/validation/common.ts`, `src/validation/*.ts`                    |
| BaseRepository     | `src/repositories/BaseRepository.ts`                                 |
| Seeders            | `src/seeders/index.ts`, `src/seeders/roleSeeder.ts`, etc.           |
| Token Blacklisting | `src/services/tokenBlacklistService.ts`                              |
| Policy Caching     | `src/services/policyCacheService.ts`                                 |

---

## Error Handling

### Architecture

#### Error Class Hierarchy

All custom errors live in `src/errors/AppError.ts`. The base class `AppError` extends the native
`Error` and adds two properties:

- `statusCode` (number) -- the HTTP status code to return.
- `isOperational` (boolean) -- always `true` for custom errors, distinguishing expected
  application errors from unexpected crashes.

The full hierarchy:

```
AppError (base, default 500)
  |-- ValidationError (400)
  |     Has: errors: Array<{ field: string; message: string }>
  |
  |-- NotFoundError (404)
  |     Constructor takes resource name, formats: "{Resource} not found"
  |
  |-- UnauthorizedError (401)
  |     Default message: "Unauthorized"
  |
  |-- ForbiddenError (403)
  |     Default message: "Forbidden"
  |
  |-- ConflictError (409)
  |     Default message: "Resource already exists"
  |
  |-- TooManyRequestsError (429)
        Has: retryAfter?: number (seconds)
        Default message: "Too many requests, please try again later"
```

Every subclass calls `Error.captureStackTrace` to produce clean stack traces that exclude the
constructor frame itself.

#### Centralized Error Handler

The error handler middleware (`src/middlewares/errorHandler.ts`) is the single Express error
handler mounted at the end of the middleware chain. It receives all errors forwarded via `next(err)`
and routes them by type in a specific priority order:

1. **Mongoose ValidationError** -- Detected by `name === "ValidationError"` AND the presence of
   an `errors` object AND the absence of `isOperational` (to distinguish from the custom
   `ValidationError`). Extracts `path` and `message` from each sub-error. Returns 400.

2. **Mongoose duplicate key error** -- Detected by `code === 11000`. Extracts the first key from
   `keyPattern` to identify the conflicting field. Returns 409 with message
   `"Duplicate value for field: {fieldName}"`.

3. **Mongoose CastError** -- Detected by `name === "CastError"`. Typically triggered by an
   invalid ObjectId format. Returns 400 with `"Invalid value provided"`.

4. **JWT JsonWebTokenError** -- Returns 401 with `"Invalid token"`.

5. **JWT TokenExpiredError** -- Returns 401 with `"Token expired"`.

6. **Zod ZodError** -- Detected by `name === "ZodError"` with an `issues` array. Maps each issue
   to `{ field: path.join("."), message }`. Returns 400.

7. **Custom ZodValidationError** -- Created by the `validate()` middleware. Detected by
   `name === "ZodValidationError"`. Uses the attached `statusCode` and `errors` array directly.

8. **Custom ValidationError** -- Checked via `instanceof`. Returns the `statusCode` (400) and
   the `errors` array.

9. **TooManyRequestsError** -- Checked via `instanceof`. Sets the `Retry-After` header if
   `retryAfter` is present. Returns 429.

10. **Any AppError subclass** -- Checked via `instanceof`. Uses the error's `statusCode` and
    `message` directly.

11. **Unknown errors** -- Falls through to the default handler. In production, returns 500 with
    `"Internal server error"`. In development, returns the actual error message and stack trace.

Logging behavior: operational errors are logged at `warn` level. Unexpected (non-operational)
errors are logged at `error` level with full details.

#### asyncHandler

`src/lib/asyncHandler.ts` provides a wrapper for async route handlers:

```typescript
const asyncHandler = (fn: AsyncRequestHandler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
```

This eliminates the need for try/catch blocks in every controller. Any rejected promise is
automatically forwarded to the centralized error handler via `next()`.

#### Response Helpers

`src/lib/response.ts` enforces the standard success response envelope:

- **`sendSuccess(res, { data, message, statusCode, meta })`** -- Returns a JSON response with
  shape `{ success: true, message, data, meta? }`. The `meta` field is only included when
  provided (used for pagination). Default status is 200.

- **`sendCreated(res, { data, message })`** -- Delegates to `sendSuccess` with status 201 and
  default message `"Created successfully"`.

- **`sendNoContent(res)`** -- Returns 204 with an empty body. Used for delete operations.

The full response contract:

```
Success: { success: true, message: string, data: T | null, meta?: PaginationMeta }
Error:   { success: false, message: string, errors?: Array<{ field, message }> }
```

### Business Rules

- All custom error classes are "operational" (`isOperational = true`). This signals that the
  error is an expected application condition (bad input, missing resource, etc.) rather than a
  bug.
- Unexpected errors (where `isOperational` is absent or false) are logged with their full stack
  trace for debugging.
- In production mode, unexpected error details are hidden from the client. Only
  `"Internal server error"` is returned.
- Mongoose errors are translated into user-friendly messages. The client never sees raw Mongoose
  error internals.
- Duplicate key errors extract the conflicting field name from `keyPattern`, so the client knows
  which field caused the conflict (e.g., `"Duplicate value for field: email"`).
- JWT errors are normalized to two messages: `"Invalid token"` and `"Token expired"`. No internal
  JWT details leak to the client.
- The error handler ordering matters: Mongoose `ValidationError` must be checked before custom
  `ValidationError` because both share the same `name` property. The distinguishing check is
  the presence of `isOperational`.

### Test Scenarios

- **Custom error classes**: Throw each custom error class (`NotFoundError`, `ConflictError`,
  etc.) from a controller and verify the response status code and JSON shape.
- **ValidationError with field errors**: Throw `new ValidationError("Bad input", [{ field: "email", message: "required" }])` and verify the `errors` array is returned.
- **Invalid ObjectId**: Send a request with an invalid ObjectId in a URL parameter (e.g.,
  `GET /api/v1/users/not-an-id`). Expect 400 with `"Invalid value provided"`.
- **Duplicate key violation**: Attempt to create a user with a username that already exists.
  Expect 409 with `"Duplicate value for field: username"`.
- **Malformed JSON body**: Send a request with invalid JSON in the body. Expect 400.
- **Expired JWT**: Send a request with an expired access token. Expect 401 with
  `"Token expired"`.
- **Tampered JWT**: Send a request with a modified JWT payload. Expect 401 with
  `"Invalid token"`.
- **Unexpected error in development**: Force an unexpected error (e.g., throw `new Error("bug")`)
  and verify the response includes the error message and stack trace.
- **Unexpected error in production**: Same scenario in production mode. Verify the response
  returns `"Internal server error"` with no stack trace.
- **TooManyRequestsError with retryAfter**: Throw `new TooManyRequestsError("Slow down", 60)`
  and verify the `Retry-After` header is set to `"60"` and status is 429.
- **asyncHandler forwarding**: Verify that a rejected promise in a controller reaches the error
  handler without an explicit try/catch.

---

## Validation

### Architecture

#### Shared Primitives

`src/validation/common.ts` defines reusable Zod schemas and the validation middleware factory.

**`objectId`** -- A string schema refined with `mongoose.Types.ObjectId.isValid`. Used anywhere
an ObjectId is expected (URL params, body references to related documents).

**`paginationQuery`** -- Shared schema for list endpoints:

| Field   | Type    | Default | Constraints              |
| ------- | ------- | ------- | ------------------------ |
| `page`  | integer | 1       | positive, coerced from string |
| `limit` | integer | 20      | positive, max 100, coerced    |
| `sort`  | string  | --      | optional                      |

**`idParam`** -- Wraps `objectId` in an object: `{ id: objectId }`. Used for all single-resource
endpoints (`GET /users/:id`, `PUT /users/:id`, etc.).

#### validate() Middleware Factory

The `validate(schema)` function accepts a `ValidationSchema` object with optional `body`,
`params`, and `query` keys (each a `ZodType`). It returns Express middleware that:

1. For each present section (`body`, `params`, `query`), calls `safeParse` on the corresponding
   `req` property.
2. On success, **replaces** the original `req.body`/`req.params`/`req.query` with the parsed
   output. This applies Zod defaults, coercion, and strips unknown fields.
3. On failure, collects all `ZodIssue` items across all sections.
4. If any issues exist, formats them as `Array<{ field: path.join("."), message }>` and creates
   a `ZodValidationError` (an `Error` with additional properties: `statusCode: 400`,
   `isOperational: true`, `errors`, `name: "ZodValidationError"`). This error is passed to
   `next()`.

The `ZodValidationError` is not a class instance but a plain `Error` augmented with
`Object.assign`. This avoids importing the custom error classes into the validation layer.

#### Per-Resource Validation Schemas

Each resource defines its own validation file:

- **`src/validation/authValidation.ts`** -- `loginSchema` (body: username + password),
  `registerSchema` (body: firstName, lastName, username, email, password, contactNo),
  `refreshTokenSchema` (body: refreshToken).

- **`src/validation/userValidation.ts`** -- `createUserSchema`, `updateUserSchema`,
  `getUserSchema`, `listUsersSchema`, `assignRolesSchema`.

- **`src/validation/roleValidation.ts`** -- `createRoleSchema`, `updateRoleSchema`,
  `getRoleSchema`, `listRolesSchema`, `assignPoliciesSchema`.

- **`src/validation/policyValidation.ts`** -- `createPolicySchema` (12+ fields including
  effect, actions, conditions, fields, priority, isGlobal, isSystem, roles),
  `updatePolicySchema`, `getPolicySchema`, `listPoliciesSchema`.

All schemas use `as const` on the schema definition objects for maximum type inference. Types
are exported via `z.infer<>` (e.g., `RegisterBody`, `LoginBody`, `CreateUserBody`,
`UpdateUserBody`, `CreatePolicyBody`, etc.).

#### Validation in the Request Pipeline

Validation runs after authentication/authorization but before the controller. The route
definition applies it per-endpoint:

```typescript
router.post("/", validate(createUserSchema), userController.createUser);
router.get("/:id", validate(getUserSchema), userController.getUser);
router.get("/", validate(listUsersSchema), userController.listUsers);
```

### Business Rules

- All request data is validated before any controller logic executes. No raw user input reaches
  the service layer.
- Pagination limit is hard-capped at 100 to prevent excessive database queries.
- ObjectIds are validated as syntactically valid MongoDB ObjectId format. This prevents Mongoose
  CastError from being thrown deeper in the stack.
- Zod's `coerce` transforms string query parameters (from the URL) into numbers where needed.
  For example, `?page=2&limit=50` arrives as strings but is coerced to numbers.
- All schemas use `as const` for compile-time type safety. The inferred types are used in
  controllers for full type checking of request bodies.
- Unknown/extra fields in the request body are silently stripped by Zod's default parsing
  behavior. This prevents clients from injecting unexpected fields (e.g., attempting to set
  `isActive` or `roles` through a registration endpoint).
- Validation errors from multiple sections (body + params + query) are collected and returned
  together, so the client can fix all issues in one round trip.

### Test Scenarios

- **Missing required field**: Send a registration request without `username`. Expect 400 with
  an error entry where `field === "username"`.
- **Extra unexpected fields**: Send a registration request with `isActive: true` in the body.
  Expect the field to be silently stripped (not present in the parsed body).
- **Negative page number**: Send `GET /users?page=-1`. Expect 400 with a message about positive
  integer requirement.
- **Limit exceeds maximum**: Send `GET /users?limit=200`. Expect 400 with a message about the
  max value of 100.
- **Invalid ObjectId in params**: Send `GET /users/not-a-valid-id`. Expect 400 with
  `"Invalid ObjectId"` message.
- **Password validation**: If the password schema enforces complexity (uppercase, number, etc.),
  send a password that fails. Expect 400 with a specific message.
- **Username format**: If the username schema enforces a regex pattern, send a username with
  disallowed characters. Expect 400 with the regex-specific message.
- **Multiple validation failures**: Send a request with both invalid params and invalid body.
  Expect a single 400 response with errors from both sections.
- **Coercion from strings**: Send `GET /users?page=2&limit=50` (string values from query string).
  Expect the controller to receive numeric `page: 2` and `limit: 50`.
- **Default values applied**: Send `GET /users` with no query params. Expect the controller to
  receive `page: 1` and `limit: 20`.
- **Sort parameter**: Send `GET /users?sort=createdAt`. Expect the string to pass through
  as-is (optional, no specific format enforced by the common schema).

---

## Data Access (BaseRepository)

### Architecture

`BaseRepository<T>` (`src/repositories/BaseRepository.ts`) is the generic data access layer.
Every entity repository extends it, inheriting typed CRUD operations and pagination.

#### Constructor

Takes a Mongoose `Model<T>` and stores it as `protected model`. Subclasses pass their specific
model:

```typescript
class UserRepository extends BaseRepository<IUser> {
  constructor() {
    super(User);
  }
}
```

#### Methods

**`findAll(options?)`** -- Paginated list query.

| Option     | Type                                    | Default           |
| ---------- | --------------------------------------- | ----------------- |
| `filter`   | `FilterQuery<T>`                        | `{}`              |
| `sort`     | `Record<string, SortOrder>`             | `{ createdAt: -1 }` |
| `page`     | `number`                                | `1`               |
| `limit`    | `number`                                | `20`              |
| `populate` | `PopulateOptions \| PopulateOptions[] \| string[]` | `[]`   |

Executes `find` and `countDocuments` in parallel via `Promise.all`. Returns
`PaginatedResult<HydratedDocument<T>>`:

```typescript
{
  data: HydratedDocument<T>[],
  meta: {
    total: number,
    page: number,
    limit: number,
    totalPages: number   // Math.ceil(total / limit)
  }
}
```

**`findById(id, options?)`** -- Single document lookup by `_id`. Returns `HydratedDocument<T>`
or `null`. Supports `populate`.

**`findOne(filter, options?)`** -- Single document lookup by arbitrary filter. Returns
`HydratedDocument<T>` or `null`. Supports `populate`.

**`create(data)`** -- Creates a new document. Uses `new this.model(data)` followed by `.save()`.
This is important because `.save()` triggers Mongoose pre-save hooks (e.g., password hashing
on the User model), whereas `Model.create()` behavior can vary.

**`updateById(id, data)`** -- Updates a document by `_id`. Uses `findByIdAndUpdate` with
`{ new: true, runValidators: true }`. The `new: true` flag returns the updated document.
The `runValidators: true` flag ensures Mongoose schema validators run on the update.

**`deleteById(id)`** -- Hard deletes a document by `_id` using `findByIdAndDelete`. In practice,
this is rarely used directly; `softDeleteById` is preferred.

**`softDeleteById(id)`** -- Sets `deletedAt` to the current date via `findByIdAndUpdate`. Uses
an `as any` cast because `deletedAt` may not be on the generic `T` type (justified type
assertion documented in project memory).

**`restore(id)`** -- Sets `deletedAt` to `null`, restoring a soft-deleted document. Critically,
it calls `.setOptions({ includeSoftDeleted: true })` to bypass the soft-delete query middleware
that would otherwise exclude the document from the find operation.

#### Soft Delete Query Middleware

Models that support soft delete (User, Role, Policy) have a pre `/^find/` Mongoose hook that
automatically adds `where({ deletedAt: null })` to every find query. This means:

- Normal queries never return soft-deleted documents.
- The `restore()` method must explicitly opt in via `setOptions({ includeSoftDeleted: true })`.
- The hook checks `this.getOptions().includeSoftDeleted` and skips the filter if true.

#### Type Assertions

Two justified `as any` casts exist in `softDeleteById` and `restore` because the generic `T`
does not always include `deletedAt` in its type definition. These are documented with ESLint
disable comments explaining the reason.

### Business Rules

- All entity repositories must extend `BaseRepository` to maintain consistent data access
  patterns.
- Pagination defaults to page 1 with 20 results per page, sorted by `createdAt` descending
  (newest first).
- The `totalPages` calculation uses `Math.ceil(total / limit)`, so a collection with 0 documents
  returns `totalPages: 0`.
- `create()` uses `new Model() + save()` rather than `Model.create()` to ensure pre-save hooks
  fire reliably.
- `updateById()` always runs validators, preventing invalid data from bypassing schema rules
  during updates.
- Soft delete is the standard deletion pattern. Hard delete via `deleteById` exists for
  edge cases but is not the default in any controller.
- Soft-deleted documents are invisible to all normal queries. Only explicit opt-in via
  `setOptions({ includeSoftDeleted: true })` can retrieve them.

### Test Scenarios

- **List with pagination**: Create 25 documents. Call `findAll({ page: 1, limit: 10 })`. Expect
  `data.length === 10`, `meta.total === 25`, `meta.totalPages === 3`.
- **List page beyond total**: Call `findAll({ page: 10, limit: 10 })` on a collection with 25
  documents. Expect `data.length === 0`, `meta.totalPages === 3`.
- **Default sort order**: Create documents at different times. Call `findAll()`. Expect the
  most recently created document first.
- **Populate support**: Call `findAll` with `populate: ["roles"]` on a user. Expect the `roles`
  field to contain full role objects rather than ObjectId strings.
- **Soft delete hides document**: Create a document, call `softDeleteById(id)`, then call
  `findById(id)`. Expect `null`.
- **Restore makes document visible**: After soft deleting, call `restore(id)`, then call
  `findById(id)`. Expect the document to be returned.
- **findOne with filter**: Call `findOne({ username: "admin" })`. Expect the matching document.
- **create triggers pre-save hooks**: Create a user with a plaintext password. Verify the
  saved document has a hashed password (not the original plaintext).
- **updateById runs validators**: Attempt to update a document with invalid data that violates
  a Mongoose schema validator. Expect a Mongoose ValidationError.
- **Hard delete removes permanently**: Call `deleteById(id)`. Verify the document cannot be
  found even with `includeSoftDeleted: true`.
- **countDocuments excludes soft-deleted**: Soft delete one of three documents. Call
  `findAll()`. Expect `meta.total === 2`.

---

## Database Seeding

### Architecture

Seeders live in `src/seeders/` and are executed via `pnpm seed`, which runs
`src/seeders/index.ts`. The seed runner:

1. Imports and validates environment variables (`src/config/env.ts`).
2. Connects to MongoDB via `connectDB()`.
3. Runs seeders in strict order: `seedRoles()` then `seedPolicies()` then `seedUsers()`.
4. Closes the MongoDB connection and exits the process.

All seeders are idempotent -- safe to run multiple times without creating duplicates.

#### roleSeeder (`src/seeders/roleSeeder.ts`)

Creates the "Admin" role using `findOneAndUpdate` with `upsert: true`:

| Field         | Value                                   |
| ------------- | --------------------------------------- |
| `name`        | `"Admin"`                               |
| `slug`        | `"admin"`                               |
| `description` | `"System administrator with full access"` |
| `isSystem`    | `true`                                  |

The filter is `{ slug: "admin" }`. If the role exists, its fields are updated. If not, it is
created.

#### policySeeder (`src/seeders/policySeeder.ts`)

Creates four system policies using `Policy.bulkWrite` with upsert operations. Each policy is
matched by its `slug` field.

**1. superadmin-full-access** (priority 1000)
- Effect: `allow`
- Actions: `["*"]` (all actions)
- Conditions: none
- Fields: `null` (all fields)
- Roles: `[adminRole._id]` (Admin role only)
- Global: `false`

**2. self-profile-read** (priority 100)
- Effect: `allow`
- Actions: `["users:read", "users:read-policies"]`
- Conditions: `[{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }]`
- Fields: `null` (all fields)
- Global: `true` (applies to all users regardless of role)

**3. self-profile-update** (priority 100)
- Effect: `allow`
- Actions: `["users:update"]`
- Conditions: `[{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }]`
- Fields: `["firstName", "lastName", "email", "contactNo"]` (limited field access)
- Global: `true`

**4. deny-inactive-users** (priority 9999)
- Effect: `deny`
- Actions: `["*"]` (all actions)
- Conditions: `[{ attribute: "subject.isActive", operator: "$eq", value: false }]`
- Global: `true`
- This is the highest-priority policy and blocks all access for inactive users.

#### userSeeder (`src/seeders/userSeeder.ts`)

Creates the initial admin user only if one does not already exist:

| Field             | Value                                                     |
| ----------------- | --------------------------------------------------------- |
| `firstName`       | `"System"`                                                |
| `lastName`        | `"Admin"`                                                 |
| `username`        | `"admin"`                                                 |
| `email`           | `"admin@payroll.local"`                                   |
| `password`        | `ADMIN_DEFAULT_PASSWORD` env var, or `"Admin@123456"`     |
| `contactNo`       | `"0000000000"`                                            |
| `roles`           | `[adminRole._id]`                                         |
| `isActive`        | `true`                                                    |
| `emailVerifiedAt` | `new Date()`                                              |

If the admin user already exists, the seeder checks whether the Admin role is assigned. If not,
it adds the role and saves. This handles the case where the user was created before the role
existed.

### Business Rules

- Seeders must run in order: roles before policies (policies reference the admin role), policies
  before users (though users do not directly depend on policies, the order is fixed).
- All seeders are idempotent. Running `pnpm seed` multiple times produces the same result.
- The policy seeder uses `bulkWrite` with upsert for efficiency -- a single round trip to
  MongoDB for all four policies.
- The role seeder uses `findOneAndUpdate` with upsert, matching on `slug`.
- The user seeder only creates if `username: "admin"` does not exist. It does not update the
  password on re-run (so changing `ADMIN_DEFAULT_PASSWORD` after initial seed has no effect on
  the existing user).
- The admin role is always assigned to the admin user, even if the user was previously created
  without it.
- System policies (`isSystem: true`) and the system role are protected by convention -- they
  should not be deleted or modified through the API.

### Test Scenarios

- **First seed run**: Run `pnpm seed` on an empty database. Expect 1 role, 4 policies, 1 user
  created. Verify the admin user has the Admin role assigned.
- **Idempotent re-run**: Run `pnpm seed` again. Expect no duplicates. Logs should show
  "0 created, N updated" for policies and "Admin user already exists" for the user.
- **Role assignment on re-run**: Manually remove the Admin role from the admin user in the
  database. Run `pnpm seed`. Expect the role to be re-assigned.
- **Password not overwritten**: Change `ADMIN_DEFAULT_PASSWORD` and re-seed. Verify the admin
  user's password is unchanged (still the original).
- **Missing admin role**: Delete the Admin role from the database. Run `pnpm seed`. Expect the
  role to be recreated, policies updated with the new role ID, and user assigned the new role.
- **Policy content verification**: After seeding, query all policies with `isSystem: true`.
  Verify that `deny-inactive-users` has priority 9999 and `superadmin-full-access` has
  priority 1000.
- **Connection cleanup**: Verify the seed process closes the MongoDB connection and exits
  cleanly regardless of success or failure.

---

## Token Blacklisting

### Architecture

`tokenBlacklistService` (`src/services/tokenBlacklistService.ts`) provides Redis-based token
invalidation. When a user logs out, their access token's JTI (JWT ID) is added to the blacklist
so that the token cannot be reused even before its natural expiration.

#### Redis Key Structure

- Key pattern: `bl:{jti}`
- Value: `"1"` (presence-based check)
- TTL: `expiresAt - now` (in seconds), minimum 1 second

The TTL ensures blacklist entries are automatically cleaned up when the token would have expired
anyway, preventing unbounded growth of the Redis keyspace.

#### Methods

**`add(jti, expiresAt)`**

1. Checks `isRedisConnected()`. If not connected, returns silently (no-op).
2. Gets the Redis client. If null, returns silently.
3. Calculates TTL as `expiresAt - Math.floor(Date.now() / 1000)`, with a floor of 1 second.
4. Sets `bl:{jti}` with the calculated TTL using `SET ... EX`.
5. On error, logs at error level and returns (does not throw).

**`isBlacklisted(jti)`**

1. Checks `isRedisConnected()`. If not connected, returns `false`.
2. Gets the Redis client. If null, returns `false`.
3. Calls `EXISTS bl:{jti}`. Returns `true` if result is 1, `false` otherwise.
4. On error, logs at error level and returns `false` (does not throw).

#### Graceful Degradation

Both methods follow a fail-open pattern:

- If Redis is not connected, operations silently no-op (`add` returns, `isBlacklisted` returns
  `false`).
- If Redis throws an error, it is caught and logged, but never propagated to the caller.

This means that when Redis is down, the blacklist is effectively disabled. Tokens remain valid
until their natural expiration. This is a deliberate availability-over-consistency trade-off.

#### Integration Point

The `authenticate` middleware checks `tokenBlacklistService.isBlacklisted(jti)` after verifying
the JWT signature and before attaching the user to the request. If the token is blacklisted,
an `UnauthorizedError` is thrown.

The `authService.logout()` method calls `tokenBlacklistService.add(jti, exp)` using the JTI
and expiration from the decoded access token.

### Business Rules

- Only access token JTIs are blacklisted. Refresh tokens are invalidated by deletion from the
  database, not via the blacklist.
- Blacklist entries auto-expire when the token would have expired, keeping the Redis keyspace
  bounded.
- Redis failure results in a fail-open condition: the blacklist is disabled, and tokens remain
  valid. This prioritizes service availability over strict security.
- Errors from Redis are logged but never thrown, ensuring the authentication flow is not
  disrupted by Redis outages.
- The minimum TTL of 1 second prevents attempting to set a key with TTL <= 0 (which Redis
  rejects).

### Test Scenarios

- **Logout blacklists token**: Log in, note the access token. Log out. Use the same access
  token. Expect 401 `"Unauthorized"`.
- **Blacklisted token check**: Call `add("test-jti", futureTimestamp)`. Call
  `isBlacklisted("test-jti")`. Expect `true`.
- **Non-blacklisted token**: Call `isBlacklisted("unknown-jti")`. Expect `false`.
- **TTL expiration**: Add a JTI with an `expiresAt` of 2 seconds from now. Wait 3 seconds.
  Call `isBlacklisted`. Expect `false` (key expired).
- **Redis disconnected -- add**: Disconnect Redis. Call `add(jti, exp)`. Expect no error thrown,
  function returns silently.
- **Redis disconnected -- isBlacklisted**: Disconnect Redis. Call `isBlacklisted(jti)`. Expect
  `false` returned, no error thrown.
- **Redis error handling**: Force a Redis error (e.g., wrong data type on key). Verify the error
  is logged and the method returns gracefully.
- **Minimum TTL floor**: Call `add("jti", pastTimestamp)` where `expiresAt` is in the past.
  Verify TTL is set to 1 (not 0 or negative).

---

## Policy Caching

### Architecture

`policyCacheService` (`src/services/policyCacheService.ts`) implements a versioned Redis cache
for ABAC policies. It eliminates redundant database queries for policy evaluation on every
request.

#### Versioning Strategy

Instead of scanning and deleting individual cache keys on policy changes (O(n) with Redis SCAN),
the service uses a global version counter:

- Version key: `abac:version` (Redis integer, incremented atomically)
- Cache key pattern: `abac:policies:{sha256(sorted roleIds)}:{version}`

When a policy changes, the version is incremented. All existing cache keys still exist but are
never read again because new requests use the new version number. Old keys expire naturally
via their TTL.

This gives O(1) invalidation regardless of how many cached entries exist.

#### Role ID Hashing

Role IDs are hashed to produce a fixed-length cache key:

1. Sort the role ID strings lexicographically.
2. Join with commas.
3. SHA-256 hash the result.

This ensures that the same set of roles always produces the same cache key, regardless of the
order in which they appear on the user.

#### Methods

**`getVersion()`**
- Returns the current integer value of `abac:version` from Redis.
- Returns `0` if the key does not exist, Redis is not connected, or an error occurs.

**`incrementVersion()`**
- Calls `INCR abac:version`. This atomically increments the version counter.
- If Redis is not connected or an error occurs, logs and returns silently.

**`getPolicies(roleIds)`**
- If Redis is not connected or `PERMISSION_CACHE_TTL === 0`, returns `{ policies: null, version: 0 }`.
- Gets the current version, hashes the role IDs, and looks up
  `abac:policies:{hash}:{version}`.
- Returns `{ policies: CachedPolicy[] | null, version: number }`. Null policies indicate a
  cache miss.

**`setPolicies(roleIds, policies, version)`**
- If Redis is not connected or `PERMISSION_CACHE_TTL === 0`, returns silently.
- Hashes the role IDs and stores the JSON-serialized policies at
  `abac:policies:{hash}:{version}` with a TTL of `PERMISSION_CACHE_TTL` seconds.

#### CachedPolicy Type

```typescript
interface CachedPolicy {
  effect: PolicyEffect;       // "allow" | "deny"
  actions: string[];          // e.g., ["users:read", "users:*"]
  conditions: PolicyCondition[];
  fields: string[] | null;
  priority: number;
}
```

#### Invalidation Triggers

The following operations call `policyCacheService.incrementVersion()` fire-and-forget (not
awaited):

- Policy create, update, or delete
- Role update or delete
- User role assignment
- User delete

These are scattered across the respective service methods. The fire-and-forget pattern means
the API response is not delayed by the cache invalidation.

#### Graceful Degradation

Like token blacklisting, the policy cache follows a fail-open pattern:

- If Redis is not connected, all cache operations no-op. The authorize middleware falls back to
  querying policies from MongoDB directly.
- If `PERMISSION_CACHE_TTL` is set to `0` in the environment, caching is completely disabled.
  Every authorization check queries the database.
- Errors are caught and logged, never thrown.

#### Integration Point

The `authorize` middleware uses the cache as follows:

1. Extract the user's role IDs from `req.user`.
2. Call `policyCacheService.getPolicies(roleIds)`.
3. If cache hit (`policies !== null`), use the cached policies.
4. If cache miss, query the database, then call `policyCacheService.setPolicies(roleIds, policies, version)`.
5. Pass the policies to the policy engine for evaluation.

### Business Rules

- The cache is keyed by the combination of roles, not by individual user. Users with the same
  set of roles share the same cache entry, maximizing cache efficiency.
- Version increment invalidates ALL cached entries across all role combinations in O(1) time.
  There is no need to know which specific entries are affected by a policy change.
- Old version cache keys are not explicitly deleted. They expire naturally when their TTL elapses.
  This means there is a brief period where stale entries coexist with fresh ones in Redis, but
  they are never read.
- Setting `PERMISSION_CACHE_TTL=0` completely disables caching. This is useful for development
  or debugging when policy changes need to take effect immediately without any cache lag.
- The fire-and-forget invalidation pattern means there is a small window (the duration of the
  Redis INCR call) where a request could read stale cached data. This is an acceptable trade-off
  for the performance benefit.
- Cache entries include the full policy data needed for evaluation (effect, actions, conditions,
  fields, priority), avoiding a second database round trip.

### Test Scenarios

- **Cache miss on first request**: Clear Redis. Make an authorized request. Verify the policies
  are fetched from the database and the cache is populated.
- **Cache hit on second request**: Make the same request again (same user/roles). Verify the
  policies are served from cache (no database query for policies).
- **Policy create invalidates cache**: Create a new policy. Make a request. Verify the cache
  version incremented and the request fetches fresh policies from the database.
- **Policy update invalidates cache**: Update an existing policy. Verify version increment and
  cache miss on next request.
- **Policy delete invalidates cache**: Delete a policy. Verify version increment and cache miss.
- **Role assignment invalidates cache**: Assign a new role to a user. Verify version increment.
- **Same roles, same cache**: Create two users with identical role sets. Verify they share the
  same cache entry (same hash).
- **Different roles, different cache**: Create two users with different roles. Verify they use
  different cache keys.
- **Redis disconnected**: Disconnect Redis. Make an authorized request. Verify the request
  succeeds by falling back to the database.
- **PERMISSION_CACHE_TTL=0**: Set the env var to 0. Verify every request queries the database
  and no cache keys are written to Redis.
- **TTL expiration**: Set a short TTL (e.g., 2 seconds). Populate the cache. Wait for TTL to
  expire. Verify the next request is a cache miss.
- **Version counter persistence**: Increment the version. Restart the application. Verify the
  version counter in Redis retains its value.
- **Concurrent invalidation**: Trigger multiple policy changes simultaneously. Verify the
  version counter increments correctly for each change (INCR is atomic).

---

## Related Modules

- [Authentication](./authentication.md) -- Uses token blacklisting for logout, error classes
  for auth failures (`UnauthorizedError`, `ForbiddenError`), and response helpers for login/
  register endpoints.
- [ABAC Engine](./abac-engine.md) -- Uses policy caching for performance, consumes
  `CachedPolicy` type, and relies on the policy engine (pure functions) for evaluation.
- All modules -- Use `BaseRepository` for data access, custom error classes for domain errors,
  `validate()` middleware for request validation, and `sendSuccess`/`sendCreated`/`sendNoContent`
  for response formatting.
