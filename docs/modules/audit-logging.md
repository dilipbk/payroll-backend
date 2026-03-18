# Audit Logging

## Table of Contents

- [Overview](#overview)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
  - [auditService](#auditservice)
  - [AuditLog Model](#auditlog-model)
- [Tracked Events](#tracked-events)
- [Business Rules](#business-rules)
- [Test Scenarios](#test-scenarios)
- [Related Modules](#related-modules)

---

## Overview

Fire-and-forget audit trail that records who did what, when, and from where.
Never blocks or fails the parent operation. Every state-changing action in the
system produces an audit log entry, providing a complete history for compliance
and debugging purposes.

---

## How It Works

1. The service layer calls `auditService.log({ actor, action, resource, resourceId, changes, ip, userAgent })`.
2. `auditService` creates an `AuditLog` document via `AuditLog.create().catch(err => logger.error(...))`.
3. No `await` -- fire-and-forget. If the write fails, the error is logged but the parent operation continues unaffected.

---

## Architecture

### auditService

**Location:** `src/services/auditService.ts`

- Single method: `log(entry: AuditEntry): void`
- `AuditEntry` fields:
  - `actor` (`string | null`) -- ID of the user performing the action
  - `action` (`string`, required) -- the operation performed
  - `resource` (`string`, required) -- the entity type affected
  - `resourceId` (`unknown`, optional) -- ID of the affected resource
  - `changes` (`unknown`, optional) -- payload describing what changed
  - `ip` (`string | null`) -- client IP address
  - `userAgent` (`string | null`) -- client User-Agent header
- Uses `AuditLog.create().catch()` internally -- never throws, never awaited

### AuditLog Model

**Location:** `src/models/AuditLog.ts`

**Fields:**

| Field        | Type                   | Required | Notes                                      |
|------------- |----------------------- |--------- |------------------------------------------- |
| `actor`      | `ObjectId` ref `User`  | No       | Nullable for system-level operations        |
| `action`     | `string`               | Yes      | e.g., `login`, `create`, `update`, `delete` |
| `resource`   | `string`               | Yes      | e.g., `auth`, `user`, `role`, `policy`      |
| `resourceId` | `Mixed`                | No       | ID of the affected resource                 |
| `changes`    | `Mixed`                | No       | What changed (update data, role IDs, etc.)  |
| `ip`         | `string`               | No       | Client IP address                           |
| `userAgent`  | `string`               | No       | Client User-Agent header                    |

**Schema options:**

- `timestamps`: only `createdAt` (`updatedAt: false`) -- records are immutable
- `toJSON`: transforms `_id` to `id`, removes `__v`

**Indexes:**

- `actor` -- look up all actions by a specific user
- `(resource, resourceId)` -- compound index for resource history queries
- `createdAt` -- time-range queries and chronological ordering

---

## Tracked Events

| Action            | Resource | When                        | Changes Content      |
|------------------ |--------- |---------------------------- |--------------------- |
| `login`           | auth     | Successful login            | --                   |
| `logout`          | auth     | Logout                      | --                   |
| `create`          | user     | User created                | --                   |
| `update`          | user     | User updated                | Update data object   |
| `delete`          | user     | User soft-deleted           | --                   |
| `assign-roles`    | user     | Roles assigned to user      | `{ roleIds }`        |
| `create`          | role     | Role created                | --                   |
| `update`          | role     | Role updated                | Update data object   |
| `delete`          | role     | Role soft-deleted           | --                   |
| `assign-policies` | role     | Policies assigned to role   | `{ policyIds }`      |
| `create`          | policy   | Policy created              | --                   |
| `update`          | policy   | Policy updated              | Update data object   |
| `delete`          | policy   | Policy soft-deleted         | --                   |

---

## Business Rules

- **Append-only**: Audit logs expose no update or delete operations. Once written, records are immutable.
- **Fire-and-forget**: Audit failures never affect the parent operation. A failed DB write during audit logging does not roll back or block the triggering request.
- **Actor resolution**: The `actor` field is the authenticated user performing the action. It is `null` for system-level operations (e.g., seeder activity).
- **IP capture**: The client IP address is captured from `req.ip` where available.
- **Single timestamp**: `AuditLog` only stores `createdAt`. There is no `updatedAt` because records are never modified.
- **No sensitive data**: Passwords and tokens must never appear in the `changes` field. Services are responsible for stripping sensitive fields before passing data to `auditService.log()`.

---

## Test Scenarios

**After each CRUD operation:**

- Verify an `AuditLog` entry exists with the correct `actor`, `action`, `resource`, and `resourceId`.
- Verify the `changes` field contains the update data for update operations.
- Verify the `changes` field contains `{ roleIds }` or `{ policyIds }` for assignment operations.
- Verify the `ip` field is captured from the request.
- Verify `createdAt` timestamp is present and accurate.

**Authentication events:**

- Verify a `login` audit entry is created on successful login with the correct actor.
- Verify a `logout` audit entry is created on logout.

**Failure resilience:**

- Simulate a DB failure during audit write and confirm the parent operation still succeeds.
- Confirm the error is logged via the application logger when the audit write fails.

**Data integrity:**

- Confirm no update or delete endpoints exist for audit log records.
- Confirm `updatedAt` is not stored on audit log documents.

---

## Related Modules

- [User Management](./user-management.md) -- Audits user CRUD and role assignment
- [Role Management](./role-management.md) -- Audits role CRUD and policy assignment
- [Policy Management](./policy-management.md) -- Audits policy CRUD
- [Authentication](./authentication.md) -- Audits login and logout events
