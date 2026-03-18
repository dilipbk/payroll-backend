# Policy Management

## Table of Contents

- [Overview](#overview)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
- [API Endpoints](#api-endpoints)
- [Policy Schema Endpoint](#policy-schema-endpoint)
- [Condition Presets](#condition-presets)
- [Business Rules](#business-rules)
- [Configuration](#configuration)
- [Test Scenarios](#test-scenarios)
- [Extension Guide](#extension-guide)
- [Related Modules](#related-modules)

---

## Overview

The Policy Management module provides CRUD operations for ABAC policies, a schema discovery endpoint for clients, condition presets for common patterns, and system policy protection. Policies are the core of the authorization system: they define what actions are allowed or denied, under what conditions, and for which roles.

Key capabilities:

- Create, read, update, and soft-delete policies
- Protect system policies from modification and deletion
- Schema discovery endpoint for UI-driven policy builders
- Condition presets for common authorization patterns (self-only, active-users-only, own-resource)
- Service-layer authorization checks via `policyService.can()`
- Automatic policy cache invalidation on changes

---

## How It Works

1. A request hits a policy route (e.g., `POST /api/v1/policies`).
2. The `authenticate` and `authorize` middleware chain runs as with all protected routes.
3. The `validate` middleware runs the Zod schema for the route.
4. The controller delegates to `policyService`.
5. If the request body includes `conditionPresets`, the service expands them into conditions via `expandPresets()` and merges with any explicit conditions before saving.
6. On create, update, or delete, the policy cache is invalidated so the authorize middleware picks up changes immediately.
7. The controller sends the formatted response.

---

## Architecture

| Layer | File | Responsibility |
|---|---|---|
| Model | `src/models/Policy.ts` | Mongoose schema, interfaces |
| Repository | `src/repositories/policyRepository.ts` | Data access, extends `BaseRepository<IPolicy>` |
| Service | `src/services/policyService.ts` | Business logic, `getSchema()`, `can()` checks |
| Controller | `src/controllers/policyController.ts` | Request/response handling via `asyncHandler` |
| Routes | `src/routes/policyRoutes.ts` | 6 route definitions with validation middleware |
| Validation | `src/validation/policyValidation.ts` | Zod schemas for create, update, list |
| Schema Config | `src/config/policySchema.ts` | `CONTEXT_ATTRIBUTES`, `OPERATORS`, `CONDITION_PRESETS`, `expandPresets()` |

### Policy Model Fields

| Field | Type | Details |
|---|---|---|
| `name` | `string` | Required, trimmed |
| `slug` | `string` | Required, unique, trimmed, lowercase |
| `description` | `string \| null` | Optional description |
| `effect` | `"allow" \| "deny"` | Whether the policy grants or denies access |
| `actions` | `string[]` | Minimum 1 entry, supports wildcards |
| `conditions` | `Array<{ attribute, operator, value }>` | Default `[]`, evaluated at request time |
| `fields` | `string[] \| null` | Field-level access control, default `null` (all fields) |
| `roles` | `ObjectId[]` | References to Role documents |
| `priority` | `number` | Default `0`, higher priority evaluated first |
| `isSystem` | `boolean` | Default `false`, protects against modification/deletion |
| `isGlobal` | `boolean` | Default `false`, applies to all users regardless of role |
| `deletedAt` | `Date \| null` | Soft delete timestamp |
| `createdAt` | `Date` | Auto-managed by Mongoose |
| `updatedAt` | `Date` | Auto-managed by Mongoose |

**Indexes:**

- `slug` (unique)
- `roles`
- `deletedAt`
- `effect` + `priority` (compound)
- `isGlobal`

### Action Wildcards

Policies support wildcard patterns in the `actions` array:

- `"*"` — matches all actions across all resources
- `"users:*"` — matches all user-related actions
- `"*:read"` — matches all read actions across resources

### Condition Evaluation

Each condition has three parts:

| Part | Description | Example |
|---|---|---|
| `attribute` | Context attribute path | `env.params.id`, `subject.isActive` |
| `operator` | Comparison operator | `$eq`, `$in`, `$regex` |
| `value` | Expected value (supports dynamic resolution) | `true`, `"$subject.id"` |

Dynamic value resolution: values prefixed with `$` are resolved at evaluation time. For example, `"$subject.id"` resolves to the requesting user's ID.

---

## API Endpoints

All endpoints are prefixed with `/api/v1` and require authentication + authorization except where noted. For full request/response schemas, see [API Reference](../references/api-reference.md).

| Method | Path | Action | Description |
|---|---|---|---|
| `GET` | `/policies` | `policies:list` | List policies with pagination |
| `GET` | `/policies/schema` | `policies:read-schema` | Get schema for policy builder |
| `GET` | `/policies/:id` | `policies:read` | Get a single policy by ID |
| `POST` | `/policies` | `policies:create` | Create a new policy |
| `PATCH` | `/policies/:id` | `policies:update` | Update policy fields |
| `DELETE` | `/policies/:id` | `policies:delete` | Soft-delete a policy |

---

## Policy Schema Endpoint

`GET /api/v1/policies/schema` returns metadata that clients can use to build policy creation UIs dynamically. The response includes:

### Actions (19 total)

All registered action strings from `src/config/actions.ts`. These represent every permission the system recognizes.

### Attributes (8 total)

Context attributes available for use in policy conditions:

| Path | Type | Category | Description |
|---|---|---|---|
| `subject.id` | `string` | subject | The requesting user's ID |
| `subject.roles` | `array` | subject | The requesting user's role IDs |
| `subject.isActive` | `boolean` | subject | Whether the requesting user is active |
| `subject.email` | `string` | subject | The requesting user's email |
| `resource.ownerId` | `string` | resource | The owner ID of the target resource |
| `env.params.id` | `string` | env | The `:id` route parameter |
| `env.method` | `string` | env | The HTTP method (GET, POST, etc.) |
| `env.path` | `string` | env | The request path |

### Operators (10 total)

| Operator | Description | Value Type |
|---|---|---|
| `$eq` | Equals | any |
| `$ne` | Not equals | any |
| `$gt` | Greater than | number |
| `$gte` | Greater than or equal | number |
| `$lt` | Less than | number |
| `$lte` | Less than or equal | number |
| `$in` | In array | array |
| `$nin` | Not in array | array |
| `$exists` | Field exists | boolean |
| `$regex` | Matches regex pattern | string |

### Presets (3 total)

Pre-built condition templates (see [Condition Presets](#condition-presets) below).

---

## Condition Presets

Condition presets are shortcuts for common authorization patterns. Clients can send `conditionPresets` in the request body instead of manually constructing conditions.

### Available Presets

| Preset Key | Name | Description | Expanded Condition |
|---|---|---|---|
| `self-only` | Self Only | Matches when the target resource ID equals the requesting user's ID | `env.params.id $eq $subject.id` |
| `active-users-only` | Active Users Only | Matches when the requesting user's `isActive` is false (for deny policies) | `subject.isActive $eq false` |
| `own-resource` | Own Resource | Matches when the resource owner is the requesting user | `resource.ownerId $eq $subject.id` |

### How Presets Work

1. The client includes `conditionPresets: ["self-only"]` in the create or update request body.
2. The service calls `expandPresets()` from `src/config/policySchema.ts` to convert preset keys into condition objects.
3. Expanded conditions are merged with any explicit `conditions` provided in the same request.
4. The `conditionPresets` field is removed from the data before saving to the database.

### Combining Presets and Explicit Conditions

```json
{
  "conditionPresets": ["self-only"],
  "conditions": [
    { "attribute": "subject.isActive", "operator": "$eq", "value": true }
  ]
}
```

This results in two conditions on the saved policy: the expanded `self-only` preset plus the explicit `isActive` condition.

---

## Business Rules

### Slug

- Must be unique (case-insensitive, stored lowercase)
- 1 to 200 characters
- Pattern: `/^[a-z0-9-]+$/` (lowercase alphanumeric and hyphens only)

### System Policies

- Policies with `isSystem: true` cannot be modified or deleted
- Attempting to update a system policy returns `403 Forbidden`
- Attempting to delete a system policy returns `403 Forbidden`
- System policies are created by the policy seeder and represent foundational access rules

### Actions Array

- At least one action is required (empty array returns `400`)
- Actions support wildcard patterns (`*`, `users:*`, `*:read`)

### Condition Presets Validation

- Unknown preset keys return `400 Bad Request` with message "Unknown condition preset: {key}"
- Only the three registered presets are valid: `self-only`, `active-users-only`, `own-resource`

### Cache Invalidation

- The policy cache is invalidated on every create, update, and delete operation
- Uses O(1) version increment (`INCR abac:version`)

### Service-Layer Authorization

- `policyService.can(userId, action, resourceContext)` allows services to perform authorization checks programmatically
- This is useful for business logic that needs to verify permissions outside of the middleware chain

### Seeded Policies

The following system policies are created by the policy seeder (`pnpm seed`):

| Name | Effect | Actions | Conditions | isGlobal | isSystem |
|---|---|---|---|---|---|
| Superadmin Full Access | allow | `*` | (none) | false | true |
| Self Profile Read | allow | `users:read` | `env.params.id $eq $subject.id` | true | true |
| Self Profile Update | allow | `users:update` | `env.params.id $eq $subject.id` | true | true |
| Deny Inactive Users | deny | `*` | `subject.isActive $eq false` | true | true |

---

## Configuration

No module-specific configuration. Policy behavior is governed by:

- The action registry (`src/config/actions.ts`) determines valid actions
- The policy schema config (`src/config/policySchema.ts`) determines available attributes, operators, and presets
- Policy cache versioning in Redis
- Pagination defaults (page 1, limit 10, max limit 100)

---

## Test Scenarios

These scenarios serve as a QA checklist for verifying policy management functionality.

### Creation

| # | Scenario | Expected Result |
|---|---|---|
| 1 | Create a valid policy | `201 Created` with policy data |
| 2 | Create with `conditionPresets: ["self-only"]` | `201 Created` — conditions expanded from preset |
| 3 | Create with both explicit conditions and conditionPresets | `201 Created` — conditions merged |
| 4 | Create with unknown preset | `400 Bad Request` — "Unknown condition preset: {key}" |
| 5 | Create with duplicate slug | `409 Conflict` |
| 6 | Create with empty actions array | `400 Bad Request` |

### Retrieval

| # | Scenario | Expected Result |
|---|---|---|
| 7 | Get policy by valid ID | `200 OK` with policy data |
| 8 | Get nonexistent policy | `404 Not Found` |
| 9 | List policies with pagination | `200 OK` with correct `meta` |

### Schema

| # | Scenario | Expected Result |
|---|---|---|
| 10 | Get schema | `200 OK` — 19 actions, 8 attributes, 10 operators, 3 presets |

### Update

| # | Scenario | Expected Result |
|---|---|---|
| 11 | Update non-system policy | `200 OK` with updated data |
| 12 | Update system policy | `403 Forbidden` |

### Deletion

| # | Scenario | Expected Result |
|---|---|---|
| 13 | Delete non-system policy | Soft delete — `deletedAt` set |
| 14 | Delete system policy | `403 Forbidden` |

---

## Extension Guide

### Adding a new condition preset

1. Open `src/config/policySchema.ts`
2. Add the new preset to the `CONDITION_PRESETS` object with `name`, `description`, and `conditions` array
3. The preset will automatically appear in the schema endpoint response and be available for use in `conditionPresets`

### Adding a new context attribute

1. Open `src/config/policySchema.ts`
2. Add the new attribute to the `CONTEXT_ATTRIBUTES` array with `path`, `type`, `description`, and `category`
3. Update the policy engine in `src/lib/policyEngine.ts` to resolve the new attribute path during evaluation

### Adding a new operator

1. Open `src/config/policySchema.ts`
2. Add the new operator to the `OPERATORS` array with `key`, `description`, and `valueType`
3. Implement the operator logic in `src/lib/policyEngine.ts`

### Adding a new action

1. Add the action constant to `src/config/actions.ts`
2. Add the route-to-action mapping in `src/config/actionMap.ts`
3. The action will automatically appear in the schema endpoint response

---

## Related Modules

- [User Management](./user-management.md) — Users' effective policies retrieved via `GET /users/:id/policies`
- [Role Management](./role-management.md) — Roles reference policies; `assign-policies` links them
- [Authentication](./authentication.md) — Policies evaluated on every authenticated request
- [Rate Limiting](./rate-limiting.md) — Policy routes subject to standard rate limiting
