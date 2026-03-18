# User Management

## Table of Contents

- [Overview](#overview)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
- [API Endpoints](#api-endpoints)
- [Business Rules](#business-rules)
- [Configuration](#configuration)
- [Test Scenarios](#test-scenarios)
- [Extension Guide](#extension-guide)
- [Related Modules](#related-modules)

---

## Overview

The User Management module provides full CRUD operations for user accounts, soft deletion, role assignment, effective policy retrieval, and field-level filtering via the ABAC authorization system. Users are the primary identity entity in the payroll system. Every authenticated request carries a resolved `req.user` that downstream middleware and controllers depend on.

Key capabilities:

- Create, read, update, and soft-delete user accounts
- Assign roles to users (full replacement, not additive)
- Retrieve effective policies for a user (role-specific + global)
- Field-level response filtering based on ABAC policy evaluation
- Self-access support via global policy conditions

---

## How It Works

1. A request hits a user route (e.g., `POST /api/v1/users`).
2. The `authenticate` middleware verifies the JWT access token and attaches `req.user`.
3. The `authorize` middleware resolves the route to an action (e.g., `users:create`), loads applicable policies from cache (or DB), and evaluates them through the policy engine. If allowed, it attaches `req.allowedFields` and `req.matchedAction`.
4. The `validate` middleware runs the request body/query/params through the appropriate Zod schema.
5. The controller delegates to `userService`, which contains all business logic.
6. `userService` calls `userRepository` for data access. The repository extends `BaseRepository<IUser>` and provides typed CRUD with pagination.
7. The controller sends the response, optionally filtering fields via `fieldFilter` based on `req.allowedFields`.

---

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Model | `src/models/User.ts` | Mongoose schema, interfaces, virtuals, hooks |
| Repository | `src/repositories/userRepository.ts` | Data access, extends `BaseRepository<IUser>` |
| Service | `src/services/userService.ts` | Business logic, validation, error throwing |
| Controller | `src/controllers/userController.ts` | Request/response handling via `asyncHandler` |
| Routes | `src/routes/userRoutes.ts` | 7 route definitions with validation middleware |
| Validation | `src/validation/userValidation.ts` | Zod schemas for create, update, list, assign-roles |

### User Model Fields

| Field | Type | Details |
|---|---|---|
| `firstName` | `string` | Required, trimmed |
| `lastName` | `string` | Required, trimmed |
| `username` | `string` | Required, unique, trimmed, lowercase |
| `email` | `string` | Required, unique, trimmed, lowercase |
| `emailVerifiedAt` | `Date \| null` | Timestamp of email verification |
| `password` | `string` | Required, min 8 chars, `select: false` |
| `profilePhoto` | `string \| null` | URL or path to profile image |
| `roles` | `ObjectId[]` | References to Role documents |
| `isActive` | `boolean` | Default `true` |
| `contactNo` | `string \| null` | Phone/contact number |
| `lastLoginIp` | `string` | IP address of last login |
| `lastLoginDate` | `Date` | Timestamp of last login |
| `refreshToken` | `string \| null` | `select: false`, rotated on refresh |
| `failedLoginAttempts` | `number` | Tracks consecutive failed logins |
| `lockedUntil` | `Date` | Account lockout expiry |
| `deletedAt` | `Date \| null` | Soft delete timestamp |
| `createdAt` | `Date` | Auto-managed by Mongoose |
| `updatedAt` | `Date` | Auto-managed by Mongoose |

**Virtual fields:**

- `fullName` — computed as `firstName + " " + lastName`

**toJSON transform:**

- `_id` renamed to `id`
- `password`, `refreshToken`, `failedLoginAttempts`, `lockedUntil`, and `__v` removed from output

**Indexes:**

- `deletedAt`
- `email`
- `username`
- `roles`

---

## API Endpoints

All endpoints are prefixed with `/api/v1` and require authentication + authorization unless noted otherwise. For full request/response schemas, see [API Reference](../references/api-reference.md).

| Method | Path | Action | Description |
|---|---|---|---|
| `GET` | `/users` | `users:list` | List users with pagination |
| `GET` | `/users/:id` | `users:read` | Get a single user by ID |
| `POST` | `/users` | `users:create` | Create a new user |
| `PATCH` | `/users/:id` | `users:update` | Update user fields |
| `DELETE` | `/users/:id` | `users:delete` | Soft-delete a user |
| `PATCH` | `/users/:id/assign-roles` | `users:assign-roles` | Replace user's roles |
| `GET` | `/users/:id/policies` | `users:read-policies` | Get effective policies for user |

---

## Business Rules

### Username

- Must be unique (case-insensitive, stored lowercase)
- 3 to 30 characters
- Alphanumeric characters and underscores only (`/^[a-zA-Z0-9_]+$/`)

### Email

- Must be unique (case-insensitive, stored lowercase)
- Must be a valid email format (validated by Zod)

### Soft Delete

- `DELETE /users/:id` sets `deletedAt` to the current timestamp rather than removing the document
- Soft-deleted users are excluded from all query results by default (pre-find hooks filter `deletedAt: null`)
- A `GET /users/:id` request for a soft-deleted user returns `404`

### Role Assignment

- `PATCH /users/:id/assign-roles` **replaces** the user's current roles entirely (not additive)
- Every role ID in the request body is validated: if any role does not exist, the request fails with `404 "Role {id}"`
- An empty roles array is valid and removes all roles from the user

### Self-Access

- Self-access is controlled by global ABAC policies (`self-profile-read`, `self-profile-update`), not by special middleware
- The condition `env.params.id $eq $subject.id` determines whether the requesting user is accessing their own profile
- Self-update is limited to the following fields: `firstName`, `lastName`, `email`, `contactNo`

### Password

- Minimum 8 characters
- Hashed via bcrypt with a cost factor of 12 on save (pre-save hook)
- Never included in API responses (`select: false` + toJSON removal)

### Effective Policies

- `GET /users/:id/policies` returns all policies assigned to the user's roles, plus all global policies (`isGlobal: true`)
- This endpoint is useful for clients that need to understand what a user can do (e.g., UI permission checks)

---

## Configuration

No module-specific configuration beyond the standard environment variables. User-related behavior is controlled by:

- ABAC policies (who can create/read/update/delete users)
- Bcrypt cost factor (hardcoded at 12 in the User model pre-save hook)
- Pagination defaults (page 1, limit 10, max limit 100)

---

## Test Scenarios

These scenarios serve as a QA checklist for verifying user management functionality.

### Creation

| # | Scenario | Expected Result |
|---|---|---|
| 1 | Create a valid user | `201 Created` with user data |
| 2 | Create with duplicate email | `409 Conflict` — "Email already in use" |
| 3 | Create with duplicate username | `409 Conflict` — "Username already taken" |
| 4 | Create with invalid (nonexistent) role IDs | `404 Not Found` — "Role {id}" |

### Retrieval

| # | Scenario | Expected Result |
|---|---|---|
| 5 | Get user by valid ID | `200 OK` with user data |
| 6 | Get nonexistent user | `404 Not Found` |
| 7 | List users with pagination | `200 OK` with correct `meta` (page, limit, total, totalPages) |
| 8 | List users with limit > 100 | `400 Bad Request` |

### Update

| # | Scenario | Expected Result |
|---|---|---|
| 9 | Update user fields | `200 OK` with updated data |
| 10 | Self-access: update own profile | `200 OK` — only allowed fields (firstName, lastName, email, contactNo) |
| 11 | Self-access: read own profile | `200 OK` via `self-profile-read` global policy |

### Deletion

| # | Scenario | Expected Result |
|---|---|---|
| 12 | Delete user | Soft delete — `deletedAt` set, subsequent GET returns `404` |

### Role Assignment

| # | Scenario | Expected Result |
|---|---|---|
| 13 | Assign roles to user | Roles replaced (not appended) |
| 14 | Assign nonexistent role | `404 Not Found` |

### Policies

| # | Scenario | Expected Result |
|---|---|---|
| 15 | Get user policies | Returns role-specific policies + global policies |

---

## Extension Guide

### Adding a new field to the User model

1. Add the field to `IUser` interface in `src/models/User.ts`
2. Add the field to the Mongoose schema in the same file
3. Update the toJSON transform if the field should be excluded from responses
4. Update `src/validation/userValidation.ts` — add the field to create and/or update schemas
5. If the field should be controllable via ABAC field-level access, no additional work is needed (the field filter operates on whatever fields the policy allows)

### Adding a new user-related action

1. Add the action constant to `src/config/actions.ts` (e.g., `users:deactivate`)
2. Add the route-to-action mapping in `src/config/actionMap.ts`
3. Add the route in `src/routes/userRoutes.ts`
4. Create or update policies to grant access to the new action

### Adding a custom query filter

1. Add a query parameter to the list validation schema in `src/validation/userValidation.ts`
2. Update the service and/or repository to apply the filter in the database query

---

## Related Modules

- [Authentication](./authentication.md) — Login, registration, token management (creates and authenticates users)
- [Role Management](./role-management.md) — Roles assigned to users, policies reference roles
- [Policy Management](./policy-management.md) — ABAC policies that control user access
- [Rate Limiting](./rate-limiting.md) — Per-user rate limiting on authenticated routes
