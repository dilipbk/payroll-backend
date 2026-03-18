# Role Management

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

The Role Management module provides CRUD operations for roles, system role protection, and policy assignment. Roles are the bridge between users and policies in the ABAC system: users are assigned roles, and policies reference roles to determine access. A role groups a set of policies that collectively define what actions a user can perform.

Key capabilities:

- Create, read, update, and soft-delete roles
- Protect system roles from deletion
- Assign policies to roles (adds role reference to each policy)
- Policy cache invalidation on role changes

---

## How It Works

1. A request hits a role route (e.g., `POST /api/v1/roles`).
2. The `authenticate` middleware verifies the JWT access token.
3. The `authorize` middleware resolves the route to an action (e.g., `roles:create`), evaluates ABAC policies, and attaches `req.allowedFields`.
4. The `validate` middleware runs the Zod schema for the route.
5. The controller delegates to `roleService`.
6. `roleService` calls `roleRepository` for data access and triggers policy cache invalidation when roles are modified.
7. The controller sends the formatted response.

---

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Model | `src/models/Role.ts` | Mongoose schema, interfaces |
| Repository | `src/repositories/roleRepository.ts` | Data access, extends `BaseRepository<IRole>` |
| Service | `src/services/roleService.ts` | Business logic, cache invalidation |
| Controller | `src/controllers/roleController.ts` | Request/response handling via `asyncHandler` |
| Routes | `src/routes/roleRoutes.ts` | 6 route definitions with validation middleware |
| Validation | `src/validation/roleValidation.ts` | Zod schemas for create, update, list, assign-policies |

### Role Model Fields

| Field | Type | Details |
|---|---|---|
| `name` | `string` | Required, unique, trimmed |
| `slug` | `string` | Required, unique, trimmed, lowercase |
| `description` | `string \| null` | Optional description |
| `isSystem` | `boolean` | Default `false`, protects against deletion |
| `deletedAt` | `Date \| null` | Soft delete timestamp |
| `createdAt` | `Date` | Auto-managed by Mongoose |
| `updatedAt` | `Date` | Auto-managed by Mongoose |

**toJSON transform:**

- `_id` renamed to `id`
- `deletedAt` and `__v` removed from output

**Indexes:**

- `deletedAt`

---

## API Endpoints

All endpoints are prefixed with `/api/v1` and require authentication + authorization. For full request/response schemas, see [API Reference](../references/api-reference.md).

| Method | Path | Action | Description |
|---|---|---|---|
| `GET` | `/roles` | `roles:list` | List roles with pagination |
| `GET` | `/roles/:id` | `roles:read` | Get a single role by ID |
| `POST` | `/roles` | `roles:create` | Create a new role |
| `PATCH` | `/roles/:id` | `roles:update` | Update role fields |
| `DELETE` | `/roles/:id` | `roles:delete` | Soft-delete a role |
| `PATCH` | `/roles/:id/assign-policies` | `roles:assign-policies` | Assign policies to this role |

---

## Business Rules

### Name

- Must be unique
- 1 to 100 characters
- Trimmed on save

### Slug

- Must be unique (case-insensitive, stored lowercase)
- 1 to 100 characters
- Pattern: `/^[a-z0-9-]+$/` (lowercase alphanumeric and hyphens only)
- **Cannot be updated** — the slug field is not included in the update validation schema

### System Roles

- Roles with `isSystem: true` cannot be deleted
- Attempting to delete a system role returns `403 Forbidden` with message "Cannot delete a system role"
- System roles can still be updated (name, description) but not deleted

### Policy Assignment

- `PATCH /roles/:id/assign-policies` uses `$addToSet` on the Policy model to add the role's ID to each policy's `roles` array
- This means policy assignment is additive from the policy's perspective (the role is added to the policy, not replacing existing roles on the policy)
- Each policy ID in the request body is validated: if any policy does not exist, the request fails with `404`

### Cache Invalidation

- The policy cache is invalidated whenever a role is updated, deleted, or has policies assigned
- This ensures the authorize middleware always evaluates against current policy data
- Invalidation uses O(1) version increment (`INCR abac:version`), not key scanning

### Seeded Roles

The following role is created by the role seeder (`pnpm seed`):

| Name | Slug | isSystem |
|---|---|---|
| Admin | `admin` | `true` |

---

## Configuration

No module-specific configuration. Role behavior is governed by:

- ABAC policies (who can manage roles)
- Policy cache versioning in Redis
- Pagination defaults (page 1, limit 10, max limit 100)

---

## Test Scenarios

These scenarios serve as a QA checklist for verifying role management functionality.

### Creation

| # | Scenario | Expected Result |
|---|---|---|
| 1 | Create a valid role | `201 Created` with role data |
| 2 | Create with duplicate slug | `409 Conflict` |

### Retrieval

| # | Scenario | Expected Result |
|---|---|---|
| 3 | Get role by valid ID | `200 OK` with role data |
| 4 | Get nonexistent role | `404 Not Found` |
| 5 | List roles with pagination | `200 OK` with correct `meta` |

### Update

| # | Scenario | Expected Result |
|---|---|---|
| 6 | Update role name/description | `200 OK` with updated data |
| 7 | Attempt to update slug | Slug not in update schema, field ignored or rejected |

### Deletion

| # | Scenario | Expected Result |
|---|---|---|
| 8 | Delete non-system role | Soft delete — `deletedAt` set |
| 9 | Delete system role | `403 Forbidden` — "Cannot delete a system role" |

### Policy Assignment

| # | Scenario | Expected Result |
|---|---|---|
| 10 | Assign policies to role | Policies now include this role in their `roles` array |
| 11 | Assign nonexistent policy | `404 Not Found` |

---

## Extension Guide

### Adding a new field to the Role model

1. Add the field to `IRole` interface in `src/models/Role.ts`
2. Add the field to the Mongoose schema
3. Update the toJSON transform if needed
4. Update `src/validation/roleValidation.ts` — add the field to create and/or update schemas

### Creating a new seeded role

1. Open `src/seeders/roleSeeder.ts`
2. Add the new role to the seed data array with appropriate `name`, `slug`, `description`, and `isSystem` values
3. Run `pnpm seed` — the seeder uses upsert logic, so it is safe to re-run

---

## Related Modules

- [User Management](./user-management.md) — Users are assigned roles via `assign-roles`
- [Policy Management](./policy-management.md) — Policies reference roles; `assign-policies` links them
- [Authentication](./authentication.md) — Authenticated user's roles are loaded for ABAC evaluation
- [Rate Limiting](./rate-limiting.md) — `assign-policies` route subject to expensive operation limiter
