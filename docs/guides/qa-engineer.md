# QA Engineer Guide

Exhaustive testing reference for the Payroll Backend API. Every scenario, validation rule, edge case, and expected response is documented here so that no behavior goes unverified.

---

## Table of Contents

1. [System Overview for Testers](#1-system-overview-for-testers)
2. [Test Environment Setup](#2-test-environment-setup)
3. [Authentication Test Matrix](#3-authentication-test-matrix)
4. [Authorization Test Matrix](#4-authorization-test-matrix)
5. [Validation Rules Catalog](#5-validation-rules-catalog)
6. [Rate Limiting Test Plan](#6-rate-limiting-test-plan)
7. [CRUD Test Scenarios](#7-crud-test-scenarios)
8. [Edge Cases and Boundary Conditions](#8-edge-cases-and-boundary-conditions)
9. [Audit Log Verification](#9-audit-log-verification)
10. [Error Response Catalog](#10-error-response-catalog)
11. [Regression Checklist](#11-regression-checklist)
12. [Module Index](#12-module-index)

---

## 1. System Overview for Testers

### Architecture at a Glance

Every request flows through a strict pipeline:

```
Client Request
  -> Express (helmet, cors, rate limiter, JSON parser, morgan logger)
    -> Route matching
      -> [authenticate middleware] (verifies JWT access token, attaches req.user)
        -> [authorize middleware] (resolves action from route, evaluates ABAC policies)
          -> Controller (request/response handling)
            -> Service (business logic)
              -> Repository (data access via Mongoose)
                -> MongoDB
```

Public routes (under `/api/v1/auth`) skip `authenticate` and `authorize`, except for `/auth/logout` and `/auth/me` which require authentication.

### Authentication Model

- **Dual JWT**: short-lived access token (default 15 minutes) and longer-lived refresh token (default 7 days).
- Access tokens are signed with `JWT_ACCESS_SECRET`; refresh tokens with `JWT_REFRESH_SECRET`.
- Refresh tokens are stored in the database and rotated on every refresh (old token invalidated, new token issued).
- On logout, the access token is blacklisted in Redis so it cannot be reused for the remainder of its TTL.

### Authorization Model (ABAC)

- **Attribute-Based Access Control**: policies define allow/deny effects, target actions (with wildcard support), optional conditions, and optional field-level restrictions.
- **Deny overrides**: if any matching deny policy exists, access is denied regardless of allow policies.
- **Field merging**: when multiple allow policies match, their allowed fields are unioned.
- **Global policies**: apply to all users regardless of role assignment.
- **System policies**: cannot be modified or deleted via the API.

### Data Layer

- **MongoDB**: primary data store. All entities use soft delete (`deletedAt` field). Timestamps (`createdAt`, `updatedAt`) on every model.
- **Redis**: used for rate limiting state, policy cache (versioned, O(1) invalidation), and token blacklisting.

### Endpoint Inventory

| Category | Count | Auth Required | Endpoints |
|---|---|---|---|
| Auth (public) | 3 | No | POST /login, POST /register, POST /refresh-token |
| Auth (protected) | 2 | Yes | POST /logout, GET /me |
| Users | 7 | Yes | GET /, GET /:id, POST /, PATCH /:id, DELETE /:id, PATCH /:id/assign-roles, GET /:id/policies |
| Roles | 6 | Yes | GET /, GET /:id, POST /, PATCH /:id, DELETE /:id, PATCH /:id/assign-policies |
| Policies | 6 | Yes | GET /, GET /:id, GET /schema, POST /, PATCH /:id, DELETE /:id |
| **Total** | **24** | | |

All endpoints are prefixed with `/api/v1`.

### Seeded Data

After running `pnpm seed`, the database contains:

| Entity | Name | Key Properties |
|---|---|---|
| Role | Admin | `isSystem: true`, slug: `admin` |
| Policy | superadmin-full-access | `effect: allow`, `actions: ["*"]`, attached to Admin role |
| Policy | self-profile-read | `isGlobal: true`, `effect: allow`, `actions: ["users:read"]`, condition: `env.params.id == $subject.id` |
| Policy | self-profile-update | `isGlobal: true`, `effect: allow`, `actions: ["users:update"]`, condition: `env.params.id == $subject.id`, fields: `["firstName", "lastName", "email", "contactNo"]` |
| Policy | deny-inactive-users | `isGlobal: true`, `effect: deny`, `actions: ["*"]`, condition: `subject.isActive == false` |
| User | admin | Has Admin role, password from `ADMIN_DEFAULT_PASSWORD` env var |

---

## 2. Test Environment Setup

### Option A: Docker (Recommended)

```bash
# Start all services (app + MongoDB + Redis)
docker-compose up

# In another terminal, seed the database
pnpm seed
```

### Option B: Local Services

1. Start MongoDB (default port 27017).
2. Start Redis (default port 6379).
3. Copy `.env.example` to `.env` and fill in:
   - `MONGODB_URI` (e.g., `mongodb://localhost:27017`)
   - `DB_NAME` (e.g., `payroll_db_test`)
   - `JWT_ACCESS_SECRET` (minimum 32 characters)
   - `JWT_REFRESH_SECRET` (minimum 32 characters)
   - `ADMIN_DEFAULT_PASSWORD` (optional, defaults to `Admin@123456`)
4. Run `pnpm install` then `pnpm seed` then `pnpm dev`.

### Obtaining an Admin Token

```bash
curl -X POST http://localhost:8080/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username": "admin", "password": "Admin@123456"}'
```

The response contains `accessToken` and `refreshToken`. Use the access token in all subsequent requests:

```
Authorization: Bearer {accessToken}
```

### Standard Response Formats

**Success:**
```json
{
  "success": true,
  "message": "Description of what happened",
  "data": { ... },
  "meta": { "page": 1, "limit": 20, "total": 5, "totalPages": 1 }
}
```

**Error:**
```json
{
  "success": false,
  "message": "Error description",
  "errors": [ ... ]
}
```

### Resetting Test State

To get a clean database between test runs:
1. Drop the database (or use a unique `DB_NAME` per run).
2. Run `pnpm seed` to recreate the baseline data.
3. Flush Redis (`FLUSHDB`) to clear rate limits, policy cache, and token blacklist.

---

## 3. Authentication Test Matrix

### 3.1 Login (POST /api/v1/auth/login)

| # | Scenario | Input | Expected Status | Expected Response | Notes |
|---|---|---|---|---|---|
| AUTH-L01 | Valid login | `{"username":"admin","password":"Admin@123456"}` | 200 | `{ success: true, data: { user: {...}, accessToken, refreshToken } }` | Verify user object has `id`, `firstName`, `lastName`, `email`, `username`, `roles` |
| AUTH-L02 | Wrong password | `{"username":"admin","password":"wrong"}` | 401 | `"Invalid credentials"` | Must not reveal whether username exists |
| AUTH-L03 | Nonexistent user | `{"username":"ghost","password":"any"}` | 401 | `"Invalid credentials"` | Same error message as wrong password (no user enumeration) |
| AUTH-L04 | Inactive user | Deactivate a user, then login | 401 | `"Invalid credentials"` | Inactive users cannot authenticate |
| AUTH-L05 | Missing username | `{"password":"test"}` | 400 | Validation error: "Username is required" | |
| AUTH-L06 | Missing password | `{"username":"admin"}` | 400 | Validation error: "Password is required" | |
| AUTH-L07 | Empty body | `{}` | 400 | Validation errors for both fields | |
| AUTH-L08 | Extra fields ignored | `{"username":"admin","password":"Admin@123456","extra":"data"}` | 200 | Success, extra field stripped | Zod strips unknown keys |
| AUTH-L09 | Account lockout (5 failures) | Wrong password 5 consecutive times | 401 | `"Account locked. Try again in 15 minutes"` | 5th attempt triggers lockout |
| AUTH-L10 | Login while locked (correct password) | Correct password during lockout window | 401 | `"Account locked. Try again in 15 minutes"` | Even correct credentials rejected |
| AUTH-L11 | Login after lockout expires | Wait 15 minutes (or manipulate `lockUntil`) | 200 | Success | Counter resets |
| AUTH-L12 | Successful login resets failure count | 4 failures then 1 success | 200 | Success, `failedLoginAttempts` reset to 0 | Verify in DB |
| AUTH-L13 | Case sensitivity of username | `{"username":"Admin","password":"Admin@123456"}` | Depends on implementation | Verify whether login is case-sensitive or not | Document actual behavior |

### 3.2 Registration (POST /api/v1/auth/register)

| # | Scenario | Input | Expected Status | Expected Response |
|---|---|---|---|---|
| AUTH-R01 | Valid registration | All required fields valid | 201 | User object + tokens |
| AUTH-R02 | Duplicate email | Email already in DB | 409 | `"Email already in use"` |
| AUTH-R03 | Duplicate username | Username already in DB | 409 | `"Username already taken"` |
| AUTH-R04 | Password too short | `"Ab1"` (< 8 chars) | 400 | `"Password must be at least 8 characters"` |
| AUTH-R05 | Password no uppercase | `"abcdefg1"` | 400 | `"Password must contain at least one uppercase letter"` |
| AUTH-R06 | Password no number | `"Abcdefgh"` | 400 | `"Password must contain at least one number"` |
| AUTH-R07 | Username too short | `"ab"` (< 3 chars) | 400 | `"Username must be at least 3 characters"` |
| AUTH-R08 | Username too long | 31 characters | 400 | Max 30 characters |
| AUTH-R09 | Username special chars | `"user@name"` | 400 | `"Username can only contain letters, numbers, and underscores"` |
| AUTH-R10 | Invalid email format | `"not-an-email"` | 400 | `"Invalid email address"` |
| AUTH-R11 | firstName too long | 51 characters | 400 | Max 50 characters |
| AUTH-R12 | lastName empty | `""` | 400 | Required |
| AUTH-R13 | All fields missing | `{}` | 400 | Multiple validation errors |
| AUTH-R14 | contactNo optional | Omit contactNo | 201 | Success |
| AUTH-R15 | Registered user can login immediately | Register then login | 200 | Login succeeds |

### 3.3 Token Refresh (POST /api/v1/auth/refresh-token)

| # | Scenario | Input | Expected Status | Expected Response |
|---|---|---|---|---|
| AUTH-T01 | Valid refresh | `{"refreshToken":"valid"}` | 200 | New accessToken + new refreshToken |
| AUTH-T02 | Old token invalidated | Use the original refresh token again | 401 | Token already used, all tokens revoked |
| AUTH-T03 | Expired refresh token | Token past 7d TTL | 401 | Invalid or expired |
| AUTH-T04 | Garbage token | `{"refreshToken":"xyz"}` | 401 | Invalid token |
| AUTH-T05 | Missing refreshToken field | `{}` | 400 | `"Refresh token is required"` |
| AUTH-T06 | Concurrent refresh (race condition) | Two simultaneous POST requests with same token | One gets 200, other gets 401 + all tokens revoked | Critical security test |
| AUTH-T07 | Refresh after logout | Logout, then try to refresh | 401 | Token invalid |
| AUTH-T08 | New access token works | Use new access token from refresh | 200 on /auth/me | Verify token is functional |
| AUTH-T09 | Old access token still works until expiry | Old access token (not blacklisted by refresh) | 200 | Access tokens are not blacklisted on refresh, only on logout |

### 3.4 Logout (POST /api/v1/auth/logout)

| # | Scenario | Input | Expected Status | Expected Response |
|---|---|---|---|---|
| AUTH-O01 | Valid logout | Valid access token | 200 | `"Logged out successfully"` |
| AUTH-O02 | Use access token after logout | Same token on /auth/me | 401 | `"Token has been revoked"` |
| AUTH-O03 | Refresh token invalidated | Try refresh after logout | 401 | Token invalid |
| AUTH-O04 | Double logout | Logout twice with same token | 401 on second | Token already blacklisted |
| AUTH-O05 | No token | No Authorization header | 401 | `"No token provided"` |

### 3.5 Get Current User (GET /api/v1/auth/me)

| # | Scenario | Input | Expected Status | Expected Response |
|---|---|---|---|---|
| AUTH-M01 | Valid token | Valid access token | 200 | User object with populated roles |
| AUTH-M02 | No token | No header | 401 | `"No token provided"` |
| AUTH-M03 | Malformed header | `"Bearer "` (empty token) | 401 | Invalid token |
| AUTH-M04 | Non-Bearer scheme | `"Basic abc123"` | 401 | No token provided or invalid format |
| AUTH-M05 | Expired access token | Expired JWT | 401 | Token expired |
| AUTH-M06 | Refresh token used as access | Refresh token in Bearer header | 401 | Invalid token (wrong secret) |
| AUTH-M07 | Token for deleted user | Delete user, then use their token | 401 | User not found or invalid |
| AUTH-M08 | Verify password not in response | Valid request | 200 | `password` field must not appear in response |
| AUTH-M09 | Verify refreshToken not in response | Valid request | 200 | `refreshToken` field must not appear in response |

---

## 4. Authorization Test Matrix

### 4.1 Complete Action Registry

All 19 actions that the system recognizes:

| Resource | Action Key | Triggered By |
|---|---|---|
| Users | `users:list` | GET /api/v1/users |
| Users | `users:read` | GET /api/v1/users/:id |
| Users | `users:create` | POST /api/v1/users |
| Users | `users:update` | PATCH /api/v1/users/:id |
| Users | `users:delete` | DELETE /api/v1/users/:id |
| Users | `users:assign-roles` | PATCH /api/v1/users/:id/assign-roles |
| Users | `users:read-policies` | GET /api/v1/users/:id/policies |
| Roles | `roles:list` | GET /api/v1/roles |
| Roles | `roles:read` | GET /api/v1/roles/:id |
| Roles | `roles:create` | POST /api/v1/roles |
| Roles | `roles:update` | PATCH /api/v1/roles/:id |
| Roles | `roles:delete` | DELETE /api/v1/roles/:id |
| Roles | `roles:assign-policies` | PATCH /api/v1/roles/:id/assign-policies |
| Policies | `policies:list` | GET /api/v1/policies |
| Policies | `policies:read` | GET /api/v1/policies/:id |
| Policies | `policies:create` | POST /api/v1/policies |
| Policies | `policies:update` | PATCH /api/v1/policies/:id |
| Policies | `policies:delete` | DELETE /api/v1/policies/:id |
| Policies | `policies:schema` | GET /api/v1/policies/schema |

### 4.2 ABAC Policy Evaluation Scenarios

| # | Scenario | Setup | Request | Expected | Verify |
|---|---|---|---|---|---|
| ABAC-01 | Admin has full access | Admin user (seeded) | Any endpoint | 200 | superadmin-full-access policy grants `*` |
| ABAC-02 | User with no roles | Create user, assign no roles | GET /api/v1/users | 403 | Message: "No roles assigned" |
| ABAC-03 | User with role but no policies | Create role (no policies), assign to user | GET /api/v1/users | 403 | Implicit deny (no matching allow) |
| ABAC-04 | Allow policy grants access | Create allow policy for `users:list`, attach to role | GET /api/v1/users | 200 | User can list users |
| ABAC-05 | Deny overrides allow | Same role has allow `users:list` AND deny `users:list` | GET /api/v1/users | 403 | Deny wins regardless of priority |
| ABAC-06 | Deny with higher priority still wins | Allow priority=100, Deny priority=50 | GET /api/v1/users | 403 | Deny-overrides is absolute |
| ABAC-07 | Deny with lower priority still wins | Allow priority=50, Deny priority=100 | GET /api/v1/users | 403 | Priority does not change deny-overrides |
| ABAC-08 | Wildcard `*` matches all | Policy: `actions: ["*"]` | Any endpoint | 200 | Full access |
| ABAC-09 | Resource wildcard `users:*` | Policy: `actions: ["users:*"]` | GET /api/v1/users | 200 | Matches all user actions |
| ABAC-10 | Resource wildcard does not cross-match | Policy: `actions: ["users:*"]` | GET /api/v1/roles | 403 | Does not match roles actions |
| ABAC-11 | Action wildcard `*:read` | Policy: `actions: ["*:read"]` | GET /api/v1/users/:id | 200 | Matches read on any resource |
| ABAC-12 | Action wildcard does not match create | Policy: `actions: ["*:read"]` | POST /api/v1/users | 403 | Only matches `:read` suffix |
| ABAC-13 | Multiple actions in one policy | Policy: `actions: ["users:list", "users:read"]` | Both endpoints | 200 | Both actions allowed |
| ABAC-14 | Self-profile-read (own ID) | Any authenticated user | GET /api/v1/users/{ownId} | 200 | Global policy condition: `env.params.id == $subject.id` |
| ABAC-15 | Self-profile-read (other ID) | Any authenticated user (no roles granting users:read) | GET /api/v1/users/{otherId} | 403 | Condition `env.params.id != $subject.id` fails |
| ABAC-16 | Self-profile-update (own ID) | Any authenticated user | PATCH /api/v1/users/{ownId} with `{"firstName":"New"}` | 200 | Global policy allows with field restrictions |
| ABAC-17 | Self-update restricted field | Any authenticated user | PATCH /api/v1/users/{ownId} with `{"isActive":false}` | 200 but field ignored | `isActive` not in allowed fields, filtered out |
| ABAC-18 | Self-update allowed + restricted mixed | Any user | PATCH /api/v1/users/{ownId} with `{"firstName":"X","isActive":false}` | 200 | Only firstName updated, isActive filtered |
| ABAC-19 | Deny-inactive-users | Deactivate user (set isActive=false) | Any protected endpoint | 403 | Global deny policy: condition `subject.isActive == false` |
| ABAC-20 | System policy cannot be updated | Admin | PATCH /api/v1/policies/{systemPolicyId} | 403 | System policies are immutable |
| ABAC-21 | System policy cannot be deleted | Admin | DELETE /api/v1/policies/{systemPolicyId} | 403 | System policies are immutable |
| ABAC-22 | Field-level access (single policy) | Policy with `fields: ["firstName", "lastName"]` | GET /api/v1/users/:id | 200 | Response only contains firstName, lastName (+ id) |
| ABAC-23 | Field-level access (merged) | Two policies: fields `["firstName"]` + `["email"]` | GET /api/v1/users/:id | 200 | Response has firstName + email (union) |
| ABAC-24 | Unrestricted fields (null) | Policy with `fields: null` | GET /api/v1/users/:id | 200 | All fields returned |
| ABAC-25 | Null fields overrides restricted | Policy A: `fields: ["firstName"]`, Policy B: `fields: null` | GET /api/v1/users/:id | 200 | All fields returned (null = unrestricted wins) |
| ABAC-26 | Multiple roles evaluated | User has Role A (allow users:list) + Role B (allow roles:list) | Both endpoints | 200 | Policies from all roles combined |

### 4.3 Condition Operators

Test each operator in a policy condition:

| Operator | Example Condition | Test Scenario |
|---|---|---|
| `$eq` | `{ attribute: "subject.isActive", operator: "$eq", value: true }` | Active user passes, inactive fails |
| `$ne` | `{ attribute: "subject.isActive", operator: "$ne", value: false }` | Active user passes |
| `$gt` | `{ attribute: "subject.failedLoginAttempts", operator: "$gt", value: 0 }` | User with 1+ failures matches |
| `$gte` | `{ attribute: "subject.failedLoginAttempts", operator: "$gte", value: 5 }` | User with 5+ failures matches |
| `$lt` | `{ attribute: "subject.failedLoginAttempts", operator: "$lt", value: 5 }` | User with < 5 failures matches |
| `$lte` | `{ attribute: "subject.failedLoginAttempts", operator: "$lte", value: 3 }` | User with <= 3 failures matches |
| `$in` | `{ attribute: "env.method", operator: "$in", value: ["GET", "HEAD"] }` | GET requests match, POST does not |
| `$nin` | `{ attribute: "env.method", operator: "$nin", value: ["DELETE"] }` | All except DELETE match |
| `$exists` | `{ attribute: "subject.email", operator: "$exists", value: true }` | User with email passes |
| `$regex` | `{ attribute: "subject.email", operator: "$regex", value: "@company\\.com$" }` | Only company emails match |

### 4.4 Dynamic Value Resolution

| Token | Resolves To | Example Usage |
|---|---|---|
| `$subject.id` | Current user's ID | `{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }` |
| `$subject.isActive` | Current user's isActive flag | Deny condition for inactive users |
| `$subject.email` | Current user's email | Regex-based domain restrictions |
| `env.params.id` | Route parameter `:id` | Self-access conditions |
| `env.method` | HTTP method (GET, POST, etc.) | Method-based restrictions |

---

## 5. Validation Rules Catalog

### 5.1 Auth Endpoints

#### POST /api/v1/auth/login

| Field | Type | Required | Min | Max | Pattern | Error on Violation |
|---|---|---|---|---|---|---|
| `username` | string | Yes | 1 | - | - | "Username is required" |
| `password` | string | Yes | 1 | - | - | "Password is required" |

#### POST /api/v1/auth/register

| Field | Type | Required | Min | Max | Pattern | Error on Violation |
|---|---|---|---|---|---|---|
| `firstName` | string | Yes | 1 | 50 | - | "First name is required" / max length error |
| `lastName` | string | Yes | 1 | 50 | - | "Last name is required" / max length error |
| `username` | string | Yes | 3 | 30 | `/^[a-zA-Z0-9_]+$/` | min/max length or "Username can only contain letters, numbers, and underscores" |
| `email` | string | Yes | - | - | valid email | "Invalid email address" |
| `password` | string | Yes | 8 | - | `/[A-Z]/`, `/[0-9]/` | "Password must be at least 8 characters", "...one uppercase letter", "...one number" |
| `contactNo` | string | No | - | - | - | - |

#### POST /api/v1/auth/refresh-token

| Field | Type | Required | Error on Violation |
|---|---|---|---|
| `refreshToken` | string | Yes | "Refresh token is required" |

### 5.2 User Endpoints

#### POST /api/v1/users (Create User)

| Field | Type | Required | Min | Max | Pattern | Notes |
|---|---|---|---|---|---|---|
| `firstName` | string | Yes | 1 | 50 | - | |
| `lastName` | string | Yes | 1 | 50 | - | |
| `username` | string | Yes | 3 | 30 | `/^[a-zA-Z0-9_]+$/` | |
| `email` | string | Yes | - | - | valid email | |
| `password` | string | Yes | 8 | - | `/[A-Z]/`, `/[0-9]/` | |
| `contactNo` | string | No | - | - | - | |
| `roles` | string[] | No | - | - | each valid ObjectId | |
| `isActive` | boolean | No | - | - | - | defaults to true |

#### PATCH /api/v1/users/:id (Update User)

| Field | Type | Required | Min | Max | Pattern |
|---|---|---|---|---|---|
| `firstName` | string | No | 1 | 50 | - |
| `lastName` | string | No | 1 | 50 | - |
| `email` | string | No | - | - | valid email |
| `contactNo` | string | No | - | - | - |
| `isActive` | boolean | No | - | - | - |

Note: `username` and `password` cannot be updated via this endpoint.

#### PATCH /api/v1/users/:id/assign-roles

| Field | Type | Required | Min Items | Item Constraint |
|---|---|---|---|---|
| `roleIds` | string[] | Yes | 1 | each must be a valid MongoDB ObjectId |

### 5.3 Role Endpoints

#### POST /api/v1/roles (Create Role)

| Field | Type | Required | Min | Max | Pattern |
|---|---|---|---|---|---|
| `name` | string | Yes | 1 | 100 | - |
| `slug` | string | Yes | 1 | 100 | `/^[a-z0-9-]+$/` |
| `description` | string | No | - | 500 | - |

#### PATCH /api/v1/roles/:id (Update Role)

| Field | Type | Required | Min | Max | Pattern |
|---|---|---|---|---|---|
| `name` | string | No | 1 | 100 | - |
| `description` | string | No | - | 500 | - |

Note: `slug` cannot be updated after creation.

#### PATCH /api/v1/roles/:id/assign-policies

| Field | Type | Required | Min Items | Item Constraint |
|---|---|---|---|---|
| `policyIds` | string[] | Yes | 1 | each must be a valid MongoDB ObjectId |

### 5.4 Policy Endpoints

#### POST /api/v1/policies (Create Policy)

| Field | Type | Required | Min | Max | Constraints |
|---|---|---|---|---|---|
| `name` | string | Yes | 1 | 200 | - |
| `slug` | string | Yes | 1 | 200 | `/^[a-z0-9-]+$/` |
| `description` | string | No | - | 500 | - |
| `effect` | string | Yes | - | - | Must be `"allow"` or `"deny"` |
| `actions` | string[] | Yes | 1 item | - | Each is a string (action key or wildcard pattern) |
| `conditions` | array | No | - | - | Each: `{ attribute: string (min 1), operator: enum, value: any }` |
| `conditionPresets` | string[] | No | - | - | Valid keys: `"self-only"`, `"active-users-only"`, `"own-resource"` |
| `fields` | string[] or null | No | - | - | Default null (unrestricted) |
| `roles` | string[] | No | - | - | Each valid ObjectId |
| `priority` | integer | No | 0 | - | Default 0 |
| `isGlobal` | boolean | No | - | - | Default false |

Condition operator enum: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$exists`, `$regex`

#### PATCH /api/v1/policies/:id (Update Policy)

All fields from create are optional. System policies (`isSystem: true`) cannot be updated.

### 5.5 Pagination Parameters (All List Endpoints)

| Parameter | Location | Type | Default | Min | Max | Error on Violation |
|---|---|---|---|---|---|---|
| `page` | query | integer | 1 | 1 | - | "Must be a positive integer" |
| `limit` | query | integer | 20 | 1 | 100 | "Must be positive" / "Maximum 100" |
| `sort` | query | string | - | - | - | Optional sort field |

### 5.6 ID Parameter Validation

All endpoints with `:id` parameter:
- Must be a valid MongoDB ObjectId (24-character hexadecimal string).
- Examples of invalid IDs: `"abc"`, `"123"`, `"not-an-id"`, `""`.
- Expected response: **400** with message `"Invalid ObjectId"`.

---

## 6. Rate Limiting Test Plan

### 6.1 Rate Limit Tiers

| Tier | Applies To | Window | Max Requests | Scope |
|---|---|---|---|---|
| Global API | All endpoints | 15 minutes | 100 | Per IP |
| Auth | POST /auth/login, POST /auth/register | 15 minutes | 10 | Per IP per path |
| Refresh | POST /auth/refresh-token | 15 minutes | 30 | Per IP |
| User Read | GET requests on protected routes | 1 minute | 60 | Per user (from token) |
| User Write | Non-GET requests on protected routes | 1 minute | 20 | Per user (from token) |
| Expensive Ops | assign-roles, assign-policies | 1 minute | 5 | Per user (from token) |

### 6.2 Test Scenarios

| # | Scenario | Steps | Expected |
|---|---|---|---|
| RL-01 | Global limit reached | Send 101 requests to any endpoint from same IP in 15min | 101st request returns 429 |
| RL-02 | Auth limit reached | Send 11 POST /auth/login from same IP in 15min | 11th returns 429 |
| RL-03 | Refresh limit reached | Send 31 POST /auth/refresh-token from same IP in 15min | 31st returns 429 |
| RL-04 | User read limit | Send 61 GET requests as same user in 1min | 61st returns 429 |
| RL-05 | User write limit | Send 21 POST/PATCH/DELETE as same user in 1min | 21st returns 429 |
| RL-06 | Expensive op limit | Send 6 assign-roles requests in 1min | 6th returns 429 |
| RL-07 | Different IPs not affected | IP-A hits limit, IP-B still works | IP-B gets 200 |
| RL-08 | Window reset | Wait for window to expire | Requests succeed again |
| RL-09 | Health endpoint exempt | Send many GET /health | Never rate limited |
| RL-10 | Redis failure fallback | Stop Redis, send requests | Rate limiting still works (in-memory fallback) |

### 6.3 Response Headers to Verify

On every response (including successful ones within limits):

| Header | Description | Example |
|---|---|---|
| `RateLimit-Limit` | Maximum requests in window | `100` |
| `RateLimit-Remaining` | Requests remaining | `98` |
| `RateLimit-Reset` | Seconds until window resets | `842` |

On 429 responses, additionally verify:
- Response body: `{ "success": false, "message": "Too many requests, please try again later." }`
- `RateLimit-Remaining` is `0`
- `Retry-After` header present (seconds until retry is allowed)

---

## 7. CRUD Test Scenarios

### 7.1 Users

#### Create (POST /api/v1/users)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| U-C01 | Valid creation | All required fields | 201 | User returned with id, timestamps, roles=[] |
| U-C02 | With roles | Include `roles: [validRoleId]` | 201 | User has role assigned |
| U-C03 | With invalid roleId | `roles: ["invalidid"]` | 400 | Invalid ObjectId |
| U-C04 | With nonexistent roleId | `roles: ["507f1f77bcf86cd799439011"]` | 404 | Role not found |
| U-C05 | Duplicate email | Same email as existing user | 409 | "Email already in use" |
| U-C06 | Duplicate username | Same username as existing | 409 | "Username already taken" |
| U-C07 | Missing required fields | Omit firstName | 400 | Validation error |
| U-C08 | Password not in response | Valid creation | 201 | `password` field absent from response |
| U-C09 | isActive defaults to true | Omit isActive | 201 | `isActive: true` in response |

#### List (GET /api/v1/users)

| # | Scenario | Query Params | Expected Status | Verify |
|---|---|---|---|---|
| U-L01 | Default pagination | None | 200 | `meta.page=1, meta.limit=20` |
| U-L02 | Custom page and limit | `?page=2&limit=5` | 200 | Correct slice of data |
| U-L03 | Page beyond total | `?page=999` | 200 | `data: []`, correct `totalPages` |
| U-L04 | Limit at maximum | `?limit=100` | 200 | Up to 100 results |
| U-L05 | Limit exceeds maximum | `?limit=101` | 400 | Validation error |
| U-L06 | Invalid page (0) | `?page=0` | 400 | Must be positive |
| U-L07 | Invalid page (negative) | `?page=-1` | 400 | Must be positive |
| U-L08 | Soft-deleted users excluded | Delete a user, then list | 200 | Deleted user not in results |
| U-L09 | Sort parameter | `?sort=createdAt` | 200 | Results sorted accordingly |
| U-L10 | Passwords never exposed | List users | 200 | No `password` field on any user |

#### Read (GET /api/v1/users/:id)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| U-R01 | Valid ID | Existing user ID | 200 | Complete user object |
| U-R02 | Nonexistent ID | Valid ObjectId, no matching user | 404 | "User not found" |
| U-R03 | Invalid ObjectId | `"abc123"` | 400 | "Invalid ObjectId" |
| U-R04 | Soft-deleted user | ID of deleted user | 404 | Not found |
| U-R05 | Populated roles | User with roles assigned | 200 | Roles are populated objects, not just IDs |

#### Update (PATCH /api/v1/users/:id)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| U-U01 | Update firstName | `{"firstName":"NewName"}` | 200 | Name changed in response |
| U-U02 | Update email to duplicate | Email of another user | 409 | "Email already in use" |
| U-U03 | Update nonexistent | Valid ObjectId, no user | 404 | "User not found" |
| U-U04 | Deactivate user | `{"isActive":false}` | 200 | User deactivated |
| U-U05 | Empty body | `{}` | 200 | No changes, still succeeds |
| U-U06 | updatedAt changes | Update any field | 200 | `updatedAt` is newer |

#### Delete (DELETE /api/v1/users/:id)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| U-D01 | Soft delete | Existing user ID | 200 | User no longer in list, `deletedAt` set in DB |
| U-D02 | Delete nonexistent | Valid ObjectId, no user | 404 | "User not found" |
| U-D03 | Delete already deleted | Same ID again | 404 | Already soft-deleted |
| U-D04 | Invalid ObjectId | `"notvalid"` | 400 | "Invalid ObjectId" |

#### Assign Roles (PATCH /api/v1/users/:id/assign-roles)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| U-AR01 | Assign single role | `{"roleIds":["validId"]}` | 200 | User has exactly that role |
| U-AR02 | Assign multiple roles | `{"roleIds":["id1","id2"]}` | 200 | User has both roles |
| U-AR03 | Replaces existing roles | User had role A, assign role B | 200 | User has only role B (not A+B) |
| U-AR04 | Empty array | `{"roleIds":[]}` | 400 | Min 1 item required |
| U-AR05 | Invalid ObjectId in array | `{"roleIds":["bad"]}` | 400 | Invalid ObjectId |
| U-AR06 | Nonexistent role | `{"roleIds":["507f1f77bcf86cd799439011"]}` | 404 | Role not found |
| U-AR07 | Missing roleIds field | `{}` | 400 | Required field |

#### Get User Policies (GET /api/v1/users/:id/policies)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| U-P01 | User with policies | User with roles that have policies | 200 | Policies listed |
| U-P02 | User with no roles | User with empty roles | 200 | Empty array |
| U-P03 | Nonexistent user | Invalid user ID | 404 | Not found |

### 7.2 Roles

#### Create (POST /api/v1/roles)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| R-C01 | Valid creation | `{"name":"Editor","slug":"editor"}` | 201 | Role with id, timestamps |
| R-C02 | With description | Include description | 201 | Description saved |
| R-C03 | Duplicate slug | Same slug as existing | 409 | "Slug already exists" or conflict error |
| R-C04 | Invalid slug format | `"My Role!"` | 400 | Must be lowercase alphanumeric + hyphens |
| R-C05 | Missing name | Omit name | 400 | Required |
| R-C06 | Missing slug | Omit slug | 400 | Required |
| R-C07 | Description too long | 501 characters | 400 | Max 500 |

#### List (GET /api/v1/roles)

| # | Scenario | Expected Status | Verify |
|---|---|---|---|
| R-L01 | Default list | 200 | Paginated, includes seeded Admin role |
| R-L02 | Soft-deleted excluded | 200 | Deleted roles not returned |

#### Read (GET /api/v1/roles/:id)

| # | Scenario | Expected Status | Verify |
|---|---|---|---|
| R-R01 | Valid ID | 200 | Role object |
| R-R02 | Nonexistent | 404 | Not found |
| R-R03 | Invalid ObjectId | 400 | Invalid ObjectId |

#### Update (PATCH /api/v1/roles/:id)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| R-U01 | Update name | `{"name":"New Name"}` | 200 | Name changed |
| R-U02 | Update system role | PATCH Admin role | 403 | System roles cannot be modified |
| R-U03 | Nonexistent | Valid ObjectId | 404 | Not found |

#### Delete (DELETE /api/v1/roles/:id)

| # | Scenario | Expected Status | Verify |
|---|---|---|---|
| R-D01 | Soft delete | 200 | Role removed from list |
| R-D02 | Delete system role (Admin) | 403 | "Cannot delete system role" or similar |
| R-D03 | Nonexistent | 404 | Not found |

#### Assign Policies (PATCH /api/v1/roles/:id/assign-policies)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| R-AP01 | Assign policies | `{"policyIds":["id1"]}` | 200 | Policies attached |
| R-AP02 | Additive (not replacement) | Role has policy A, assign B | 200 | Role has A + B ($addToSet) |
| R-AP03 | Duplicate policy | Assign same policy twice | 200 | Only one entry ($addToSet deduplicates) |
| R-AP04 | Empty array | `{"policyIds":[]}` | 400 | Min 1 required |
| R-AP05 | Nonexistent policy | Invalid policy ID | 404 | Not found |
| R-AP06 | System role | Assign to Admin role | 403 or 200 | Verify behavior |

### 7.3 Policies

#### Create (POST /api/v1/policies)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| P-C01 | Valid allow policy | Required fields + `effect:"allow"` | 201 | Policy created |
| P-C02 | Valid deny policy | `effect:"deny"` | 201 | Deny policy created |
| P-C03 | With conditions | Include conditions array | 201 | Conditions stored |
| P-C04 | With conditionPresets | `conditionPresets:["self-only"]` | 201 | Conditions expanded from preset |
| P-C05 | Unknown preset | `conditionPresets:["unknown"]` | 400 | Invalid preset key |
| P-C06 | With fields array | `fields:["firstName","lastName"]` | 201 | Field restrictions stored |
| P-C07 | With fields null | `fields:null` | 201 | Unrestricted |
| P-C08 | With roles | `roles:["validRoleId"]` | 201 | Policy linked to roles |
| P-C09 | Global policy | `isGlobal:true` | 201 | Applies to all users |
| P-C10 | Invalid effect | `effect:"maybe"` | 400 | Must be "allow" or "deny" |
| P-C11 | Empty actions | `actions:[]` | 400 | Min 1 item |
| P-C12 | Duplicate slug | Same slug as existing | 409 | Conflict |
| P-C13 | Condition with invalid operator | `operator:"$bad"` | 400 | Invalid operator |
| P-C14 | Priority negative | `priority:-1` | 400 | Must be >= 0 |
| P-C15 | Wildcard action | `actions:["*"]` | 201 | Valid wildcard |
| P-C16 | Resource wildcard | `actions:["users:*"]` | 201 | Valid pattern |

#### List (GET /api/v1/policies)

| # | Scenario | Expected Status | Verify |
|---|---|---|---|
| P-L01 | Default list | 200 | Includes 4 seeded system policies |
| P-L02 | Pagination works | 200 | Meta fields correct |

#### Get Schema (GET /api/v1/policies/schema)

| # | Scenario | Expected Status | Verify |
|---|---|---|---|
| P-S01 | Schema endpoint | 200 | Contains actions (19), attributes, operators (10), presets (3) |
| P-S02 | All 19 actions present | 200 | Verify exact action keys |
| P-S03 | All 10 operators present | 200 | `$eq,$ne,$gt,$gte,$lt,$lte,$in,$nin,$exists,$regex` |
| P-S04 | All 3 presets present | 200 | `self-only, active-users-only, own-resource` |

#### Read (GET /api/v1/policies/:id)

| # | Scenario | Expected Status | Verify |
|---|---|---|---|
| P-R01 | Valid ID | 200 | Policy object with all fields |
| P-R02 | Nonexistent | 404 | Not found |
| P-R03 | Invalid ObjectId | 400 | Invalid ObjectId |

#### Update (PATCH /api/v1/policies/:id)

| # | Scenario | Input | Expected Status | Verify |
|---|---|---|---|---|
| P-U01 | Update name | `{"name":"Updated"}` | 200 | Name changed |
| P-U02 | Update system policy | Any system policy | 403 | Cannot modify system policy |
| P-U03 | Change effect | `{"effect":"deny"}` | 200 | Effect changed |
| P-U04 | Add conditions | `{"conditions":[...]}` | 200 | Conditions added |
| P-U05 | Nonexistent | Valid ObjectId | 404 | Not found |

#### Delete (DELETE /api/v1/policies/:id)

| # | Scenario | Expected Status | Verify |
|---|---|---|---|
| P-D01 | Soft delete | 200 | Removed from list |
| P-D02 | Delete system policy | 403 | Cannot delete system policy |
| P-D03 | Nonexistent | 404 | Not found |

---

## 8. Edge Cases and Boundary Conditions

### 8.1 Soft Delete Behavior

| # | Scenario | Expected |
|---|---|---|
| EC-SD01 | GET list excludes soft-deleted entities | Deleted items not in response |
| EC-SD02 | GET by ID returns 404 for soft-deleted | "Not found" |
| EC-SD03 | Delete an already-deleted entity | 404 |
| EC-SD04 | Soft-deleted user cannot login | 401 "Invalid credentials" |
| EC-SD05 | Soft-deleted role still on user.roles | Verify stale reference handling |
| EC-SD06 | Soft-deleted policy still on role | Verify stale reference handling |

### 8.2 System Entity Protection

| # | Scenario | Expected |
|---|---|---|
| EC-SE01 | Update Admin role (isSystem) | 403 |
| EC-SE02 | Delete Admin role | 403 |
| EC-SE03 | Update superadmin-full-access policy | 403 |
| EC-SE04 | Delete self-profile-read policy | 403 |
| EC-SE05 | Update deny-inactive-users policy | 403 |
| EC-SE06 | Create policy with isSystem=true via API | Verify: isSystem should not be settable via API |

### 8.3 Token Edge Cases

| # | Scenario | Expected |
|---|---|---|
| EC-TK01 | Access token with tampered payload | 401 signature verification fails |
| EC-TK02 | Token signed with wrong secret | 401 invalid token |
| EC-TK03 | Token with future `iat` | Behavior depends on clock skew tolerance |
| EC-TK04 | Extremely long Authorization header | 401 or 400 |
| EC-TK05 | Token for user whose role was deleted after token issued | Authorize re-evaluates from DB; may get 403 |
| EC-TK06 | Multiple Bearer tokens in header | Only first parsed |

### 8.4 MongoDB ObjectId Edge Cases

| # | Input | Expected |
|---|---|---|
| EC-OI01 | 24-char hex string (valid) | Accepted |
| EC-OI02 | 23-char string | 400 Invalid ObjectId |
| EC-OI03 | 25-char string | 400 Invalid ObjectId |
| EC-OI04 | 24-char with non-hex chars | 400 Invalid ObjectId |
| EC-OI05 | Empty string `""` | 400 Invalid ObjectId |
| EC-OI06 | SQL injection attempt `"1; DROP TABLE users"` | 400 Invalid ObjectId |
| EC-OI07 | NoSQL injection `{"$gt":""}` | 400 (Zod validates as string) |

### 8.5 Request Body Edge Cases

| # | Scenario | Expected |
|---|---|---|
| EC-RB01 | No Content-Type header | 400 or empty body |
| EC-RB02 | Content-Type: text/plain | Body not parsed, validation fails |
| EC-RB03 | Malformed JSON body | 400 JSON parse error |
| EC-RB04 | Very large body (> 1MB) | 413 Payload too large (Express default) |
| EC-RB05 | Array as body instead of object | 400 validation error |
| EC-RB06 | Null body | 400 validation error |
| EC-RB07 | Nested object injection | Extra nested fields stripped by Zod |
| EC-RB08 | Unicode in string fields | Should be accepted (valid UTF-8) |
| EC-RB09 | HTML/script tags in string fields | Stored as-is (no XSS risk in API-only backend) |
| EC-RB10 | Extremely long string (10K chars) | Rejected by max length validation |

### 8.6 Pagination Edge Cases

| # | Scenario | Expected |
|---|---|---|
| EC-PG01 | page=1, limit=1 on 100 items | 1 item, totalPages=100 |
| EC-PG02 | page=100, limit=1 on 100 items | Last item |
| EC-PG03 | page=101, limit=1 on 100 items | Empty data, totalPages=100 |
| EC-PG04 | limit=0 | 400 must be positive |
| EC-PG05 | page=0 | 400 must be positive |
| EC-PG06 | limit=100 (maximum) | 200 OK |
| EC-PG07 | limit=101 (over maximum) | 400 |
| EC-PG08 | page as float (1.5) | 400 must be integer |
| EC-PG09 | page as string ("abc") | 400 |
| EC-PG10 | Negative limit | 400 |
| EC-PG11 | Empty collection | 200, data=[], total=0, totalPages=0 |

### 8.7 Concurrency and Race Conditions

| # | Scenario | Expected |
|---|---|---|
| EC-RC01 | Two concurrent refresh requests with same token | One succeeds, one fails, all tokens revoked |
| EC-RC02 | Update same user concurrently | Last write wins (no optimistic locking) |
| EC-RC03 | Delete user while they have active request | Request completes or fails gracefully |
| EC-RC04 | Assign roles while user is being evaluated by authorize | Eventual consistency (current request uses old roles) |

### 8.8 Policy Cache

| # | Scenario | Expected |
|---|---|---|
| EC-PC01 | Create/update/delete policy | Cache version incremented, next request uses fresh policies |
| EC-PC02 | Redis cache miss | Falls back to database query |
| EC-PC03 | Redis down entirely | Policies loaded from DB every request |
| EC-PC04 | Stale cache after Redis restart | Version mismatch triggers reload |

---

## 9. Audit Log Verification

### 9.1 Expected Audit Log Entries

After each operation, query the AuditLog collection in MongoDB to verify an entry was created.

#### Authentication Events

| Operation | actor | action | resource | resourceId | changes |
|---|---|---|---|---|---|
| Successful login | userId | `login` | `auth` | - | - |
| Failed login | null or IP | `login-failed` | `auth` | - | `{ username }` |
| Logout | userId | `logout` | `auth` | - | - |
| Token refresh | userId | `refresh-token` | `auth` | - | - |
| Registration | newUserId | `register` | `auth` | newUserId | - |

#### User Events

| Operation | actor | action | resource | resourceId | changes |
|---|---|---|---|---|---|
| Create user | actorId | `create` | `user` | newUserId | Creation data (password excluded) |
| Update user | actorId | `update` | `user` | targetUserId | Update data only |
| Delete user | actorId | `delete` | `user` | targetUserId | - |
| Assign roles | actorId | `assign-roles` | `user` | targetUserId | `{ roleIds: [...] }` |

#### Role Events

| Operation | actor | action | resource | resourceId | changes |
|---|---|---|---|---|---|
| Create role | actorId | `create` | `role` | newRoleId | Creation data |
| Update role | actorId | `update` | `role` | targetRoleId | Update data |
| Delete role | actorId | `delete` | `role` | targetRoleId | - |
| Assign policies | actorId | `assign-policies` | `role` | targetRoleId | `{ policyIds: [...] }` |

#### Policy Events

| Operation | actor | action | resource | resourceId | changes |
|---|---|---|---|---|---|
| Create policy | actorId | `create` | `policy` | newPolicyId | Creation data |
| Update policy | actorId | `update` | `policy` | targetPolicyId | Update data |
| Delete policy | actorId | `delete` | `policy` | targetPolicyId | - |

### 9.2 Fields to Verify on Every Audit Log Entry

| Field | Check |
|---|---|
| `actor` | Correct user ID (or null for unauthenticated) |
| `action` | Matches the operation performed |
| `resource` | Correct resource type |
| `resourceId` | Correct target entity ID |
| `changes` | Contains the data that was sent (sensitive fields like password excluded) |
| `ip` | Client IP address is captured |
| `createdAt` | Timestamp is recent and accurate |

### 9.3 Negative Audit Cases

| # | Scenario | Expected |
|---|---|---|
| AUD-N01 | Failed validation (400) | No audit log entry created |
| AUD-N02 | Unauthorized request (401) | No audit log entry (or a security event log) |
| AUD-N03 | Forbidden request (403) | Optionally logged as access-denied event |
| AUD-N04 | Not found (404) | No audit log entry |
| AUD-N05 | Password never in changes | Verify password field excluded from all audit entries |

---

## 10. Error Response Catalog

### 10.1 HTTP 400 - Bad Request

| Trigger | Message | Errors Field |
|---|---|---|
| Zod validation failure | "Validation error" | Array of `{ field, message }` objects |
| Invalid ObjectId parameter | "Invalid ObjectId" | - |
| Empty required array (e.g., actions) | "Validation error" | Field-specific message |
| Invalid enum value (e.g., effect) | "Validation error" | Expected values listed |
| Malformed JSON body | "Unexpected token..." | - |
| Invalid condition operator | "Validation error" | Valid operators listed |

### 10.2 HTTP 401 - Unauthorized

| Trigger | Message |
|---|---|
| No Authorization header | "No token provided" |
| Invalid/malformed JWT | "Invalid token" |
| Expired access token | "Token expired" or "jwt expired" |
| Blacklisted token (post-logout) | "Token has been revoked" |
| Wrong token type (refresh as access) | "Invalid token" (signature mismatch) |
| Invalid login credentials | "Invalid credentials" |
| Account locked | "Account locked. Try again in 15 minutes" |
| Expired refresh token | "Invalid or expired refresh token" |
| Already-rotated refresh token | "Refresh token already used -- all tokens revoked" |
| User deleted after token issued | "User not found" |

### 10.3 HTTP 403 - Forbidden

| Trigger | Message |
|---|---|
| ABAC deny policy matched | "Access denied" or "Forbidden" |
| User has no roles | "No roles assigned" |
| No matching allow policy | "Access denied" |
| Inactive user (deny-inactive-users) | "Access denied" |
| Modify/delete system role | "Cannot modify system role" / "Cannot delete system role" |
| Modify/delete system policy | "Cannot modify system policy" / "Cannot delete system policy" |

### 10.4 HTTP 404 - Not Found

| Trigger | Message |
|---|---|
| User not found by ID | "User not found" |
| Role not found by ID | "Role not found" |
| Policy not found by ID | "Policy not found" |
| Referenced role in assign-roles | "Role not found" |
| Referenced policy in assign-policies | "Policy not found" |
| Soft-deleted entity accessed by ID | "Not found" (same as never existed) |

### 10.5 HTTP 409 - Conflict

| Trigger | Message |
|---|---|
| Duplicate email (user create/update) | "Email already in use" |
| Duplicate username (user create) | "Username already taken" |
| Duplicate slug (role create) | Conflict error with slug reference |
| Duplicate slug (policy create) | Conflict error with slug reference |

### 10.6 HTTP 429 - Too Many Requests

| Trigger | Message |
|---|---|
| Any rate limit exceeded | "Too many requests, please try again later." |

### 10.7 HTTP 500 - Internal Server Error

| Trigger | Message |
|---|---|
| Unhandled exception | "Internal server error" (generic, no stack trace in production) |
| Database connection failure | "Internal server error" |

**Security verification:** In production mode (`NODE_ENV=production`), verify that 500 responses never contain:
- Stack traces
- Database connection strings
- Internal file paths
- Mongoose error details beyond sanitized messages

---

## 11. Regression Checklist

Execute these steps sequentially before each release. Every step must pass.

### Phase 1: Baseline Setup

- [ ] 1. Run `pnpm seed` -- verify no errors
- [ ] 2. Verify 1 role (Admin), 4 policies, 1 user (admin) in database
- [ ] 3. Login as admin -- verify 200, tokens returned
- [ ] 4. GET /auth/me -- verify admin user data returned

### Phase 2: Core CRUD

- [ ] 5. Create a new role "tester" -- verify 201
- [ ] 6. Create a new user with the tester role -- verify 201
- [ ] 7. Create an allow policy for `users:list` and `users:read`, attach to tester role -- verify 201
- [ ] 8. Login as the new user -- verify 200
- [ ] 9. GET /users as new user -- verify 200 (policy allows)
- [ ] 10. POST /users as new user -- verify 403 (no create policy)
- [ ] 11. GET /users/{ownId} as new user -- verify 200 (self-profile-read)
- [ ] 12. GET /users/{adminId} as new user -- verify 200 (users:read policy) or 403 (if policy is self-only)
- [ ] 13. PATCH /users/{ownId} as new user -- verify 200 with field restrictions (self-profile-update)

### Phase 3: ABAC

- [ ] 14. Create deny policy for `users:list`, attach to tester role -- verify new user now gets 403 on GET /users
- [ ] 15. Remove deny policy -- verify access restored
- [ ] 16. Deactivate new user (isActive=false as admin) -- verify new user gets 403 on all endpoints
- [ ] 17. Reactivate new user -- verify access restored

### Phase 4: Token Lifecycle

- [ ] 18. Refresh token as new user -- verify new tokens returned
- [ ] 19. Use old refresh token -- verify 401, all tokens revoked
- [ ] 20. Login again as new user -- verify success
- [ ] 21. Logout -- verify 200
- [ ] 22. Use access token after logout -- verify 401 "Token has been revoked"

### Phase 5: System Protection

- [ ] 23. Try to update Admin role -- verify 403
- [ ] 24. Try to delete Admin role -- verify 403
- [ ] 25. Try to update superadmin-full-access policy -- verify 403
- [ ] 26. Try to delete any system policy -- verify 403

### Phase 6: Validation and Edge Cases

- [ ] 27. POST /auth/register with invalid data -- verify 400 with field-level errors
- [ ] 28. GET /users/invalid-id -- verify 400 "Invalid ObjectId"
- [ ] 29. GET /users?page=0 -- verify 400
- [ ] 30. GET /users?limit=101 -- verify 400

### Phase 7: Rate Limiting

- [ ] 31. Send 11 rapid POST /auth/login requests -- verify 429 on 11th
- [ ] 32. Verify RateLimit headers on responses

### Phase 8: Audit Trail

- [ ] 33. Check audit logs for operations in steps 5-22 -- verify entries exist with correct actor, action, resource

---

## 12. Module Index

Cross-reference with detailed module documentation for deep dives into each area.

| Module | Doc Path | Focus Area | Key Scenarios |
|---|---|---|---|
| Authentication | [authentication.md](../modules/authentication.md) | Token flow, lockout, blacklisting | AUTH-L01 to AUTH-M09 |
| User Management | [user-management.md](../modules/user-management.md) | User CRUD, role assignment, self-access | U-C01 to U-P03 |
| Role Management | [role-management.md](../modules/role-management.md) | Role CRUD, policy assignment, system role protection | R-C01 to R-AP06 |
| Policy Management | [policy-management.md](../modules/policy-management.md) | Policy CRUD, schema, presets, conditions | P-C01 to P-D03 |
| ABAC Engine | [abac-engine.md](../modules/abac-engine.md) | Authorization logic, wildcards, conditions, field filtering | ABAC-01 to ABAC-26 |
| Rate Limiting | [rate-limiting.md](../modules/rate-limiting.md) | All 6 tiers, headers, fallback behavior | RL-01 to RL-10 |
| Audit Logging | [audit-logging.md](../modules/audit-logging.md) | Audit trail verification, negative cases | AUD-N01 to AUD-N05 |
| Infrastructure | [infrastructure.md](../modules/infrastructure.md) | Error handling, validation, seeding, env config | EC-* scenarios |

### Quick Reference: Test ID Prefixes

| Prefix | Area |
|---|---|
| AUTH-L | Login |
| AUTH-R | Registration |
| AUTH-T | Token refresh |
| AUTH-O | Logout |
| AUTH-M | Me endpoint |
| ABAC | Authorization / ABAC |
| U-C | User create |
| U-L | User list |
| U-R | User read |
| U-U | User update |
| U-D | User delete |
| U-AR | User assign roles |
| U-P | User policies |
| R-C | Role create |
| R-L | Role list |
| R-R | Role read |
| R-U | Role update |
| R-D | Role delete |
| R-AP | Role assign policies |
| P-C | Policy create |
| P-L | Policy list |
| P-S | Policy schema |
| P-R | Policy read |
| P-U | Policy update |
| P-D | Policy delete |
| RL | Rate limiting |
| EC-SD | Edge case: soft delete |
| EC-SE | Edge case: system entities |
| EC-TK | Edge case: tokens |
| EC-OI | Edge case: ObjectId |
| EC-RB | Edge case: request body |
| EC-PG | Edge case: pagination |
| EC-RC | Edge case: race conditions |
| EC-PC | Edge case: policy cache |
| AUD-N | Audit negative cases |
