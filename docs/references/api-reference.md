# API Reference

Base URL: `/api/v1`

All requests and responses use `Content-Type: application/json`.

---

## Table of Contents

- [Response Envelope](#response-envelope)
- [Authentication](#authentication)
- [Rate Limiting](#rate-limiting)
- [Error Codes](#error-codes)
- [Auth Endpoints](#auth-endpoints)
  - [POST /auth/login](#post-authlogin)
  - [POST /auth/register](#post-authregister)
  - [POST /auth/refresh-token](#post-authrefresh-token)
  - [POST /auth/logout](#post-authlogout)
  - [GET /auth/me](#get-authme)
- [User Endpoints](#user-endpoints)
  - [GET /users](#get-users)
  - [GET /users/:id](#get-usersid)
  - [POST /users](#post-users)
  - [PATCH /users/:id](#patch-usersid)
  - [DELETE /users/:id](#delete-usersid)
  - [PATCH /users/:id/assign-roles](#patch-usersidassign-roles)
  - [GET /users/:id/policies](#get-usersidpolicies)
- [Role Endpoints](#role-endpoints)
  - [GET /roles](#get-roles)
  - [GET /roles/:id](#get-rolesid)
  - [POST /roles](#post-roles)
  - [PATCH /roles/:id](#patch-rolesid)
  - [DELETE /roles/:id](#delete-rolesid)
  - [PATCH /roles/:id/assign-policies](#patch-rolesidassign-policies)
- [Policy Endpoints](#policy-endpoints)
  - [GET /policies](#get-policies)
  - [GET /policies/schema](#get-policiesschema)
  - [GET /policies/:id](#get-policiesid)
  - [POST /policies](#post-policies)
  - [PATCH /policies/:id](#patch-policiesid)
  - [DELETE /policies/:id](#delete-policiesid)

---

## Response Envelope

Every response follows a consistent envelope structure.

### Success Response

```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": { ... },
  "meta": {
    "total": 50,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

The `meta` field is present only on paginated list endpoints. Single-resource responses omit it.

### Error Response

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "email", "message": "Invalid email address" }
  ]
}
```

The `errors` array is present only for validation errors. Other error types return only `success` and `message`.

---

## Authentication

Protected endpoints require a Bearer token in the `Authorization` header:

```
Authorization: Bearer <accessToken>
```

Tokens are obtained via the login or register endpoints. Access tokens expire after 15 minutes by default. Use the refresh-token endpoint to obtain a new pair.

---

## Rate Limiting

The API enforces multiple rate limiting layers. All limiters return standard `RateLimit-*` headers (draft-7).

| Layer | Limiter | Scope | Default Limit | Window | Applies To |
|-------|---------|-------|---------------|--------|------------|
| 1 | Global | Per IP | 100 requests | 15 min | All routes (except `/health`) |
| 2 | Auth | Per IP + endpoint | 10 requests | 15 min | `/auth/login`, `/auth/register` |
| 2 | Refresh | Per IP | 30 requests | 15 min | `/auth/refresh-token` |
| 3 | User Read | Per user | 60 requests | 1 min | All protected GET routes |
| 3 | User Write | Per user | 20 requests | 1 min | All protected non-GET routes |
| 4 | Expensive | Per user | 5 requests | 1 min | `assign-roles`, `assign-policies` |

When a limit is exceeded, the API returns `429 Too Many Requests`.

---

## Error Codes

| Status | Meaning | Typical Cause |
|--------|---------|---------------|
| 400 | Bad Request | Validation failure, invalid ObjectId |
| 401 | Unauthorized | Missing/invalid/expired token, invalid credentials, account locked |
| 403 | Forbidden | ABAC policy denied access, system resource modification attempted |
| 404 | Not Found | Resource does not exist or was soft-deleted |
| 409 | Conflict | Duplicate email, username, or slug |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Internal Server Error | Unexpected server failure |

---

## Auth Endpoints

Auth endpoints are public (no Bearer token required) except for logout and me.

---

### POST /auth/login

Authenticate a user and receive a token pair.

- **Auth:** None
- **Rate Limit:** Auth (10 req / 15 min per IP + endpoint)

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `username` | string | Yes | Min length 1 |
| `password` | string | Yes | Min length 1 |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": { "id": "...", "firstName": "...", "lastName": "...", "username": "...", "email": "...", "roles": [...], "isActive": true },
    "accessToken": "eyJhbGciOi...",
    "refreshToken": "eyJhbGciOi..."
  }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure (missing/invalid fields) |
| 401 | Invalid credentials or account locked |
| 429 | Rate limit exceeded |

---

### POST /auth/register

Create a new user account and receive a token pair.

- **Auth:** None
- **Rate Limit:** Auth (10 req / 15 min per IP + endpoint)

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `firstName` | string | Yes | 1 - 50 characters |
| `lastName` | string | Yes | 1 - 50 characters |
| `username` | string | Yes | 3 - 30 characters, alphanumeric and underscores only (`/^[a-zA-Z0-9_]+$/`) |
| `email` | string | Yes | Valid email address |
| `password` | string | Yes | Min 8 characters, must contain at least one uppercase letter (`/[A-Z]/`) and one digit (`/[0-9]/`) |
| `contactNo` | string | No | -- |

#### Success Response

**Status:** `201 Created`

```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": { "id": "...", "firstName": "...", "lastName": "...", "username": "...", "email": "..." },
    "accessToken": "eyJhbGciOi...",
    "refreshToken": "eyJhbGciOi..."
  }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure |
| 409 | Email or username already exists |
| 429 | Rate limit exceeded |

---

### POST /auth/refresh-token

Exchange a valid refresh token for a new token pair. The previous refresh token is invalidated (rotation).

- **Auth:** None
- **Rate Limit:** Refresh (30 req / 15 min per IP)

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `refreshToken` | string | Yes | Min length 1 |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "Token refreshed successfully",
  "data": {
    "accessToken": "eyJhbGciOi...",
    "refreshToken": "eyJhbGciOi..."
  }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure |
| 401 | Invalid, expired, or already-used refresh token |
| 429 | Rate limit exceeded |

---

### POST /auth/logout

Invalidate the current user's refresh token.

- **Auth:** Required (Bearer token)
- **Rate Limit:** Global only

#### Request Body

None.

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "Logged out successfully"
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 401 | Missing or invalid access token |

---

### GET /auth/me

Retrieve the currently authenticated user's profile.

- **Auth:** Required (Bearer token)
- **Rate Limit:** Global only

#### Request Body

None.

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": {
    "user": { "id": "...", "firstName": "...", "lastName": "...", "username": "...", "email": "...", "roles": [...], "isActive": true }
  }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 401 | Missing or invalid access token |

---

## User Endpoints

All user endpoints require authentication and are subject to ABAC authorization. The `authenticate`, `authorize`, `userReadLimiter`, and `userWriteLimiter` middleware are applied at the router level.

---

### GET /users

List all users with pagination.

- **Auth:** Required
- **ABAC Action:** `users:list`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Query Parameters

| Field | Type | Required | Constraints | Default |
|-------|------|----------|-------------|---------|
| `page` | integer | No | Positive integer | 1 |
| `limit` | integer | No | Positive integer, max 100 | 20 |
| `sort` | string | No | Field name, prefix with `-` for descending | -- |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": [
    { "id": "...", "firstName": "...", "lastName": "...", "username": "...", "email": "...", "roles": [...], "isActive": true }
  ],
  "meta": {
    "total": 50,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 429 | Rate limit exceeded |

---

### GET /users/:id

Retrieve a single user by ID.

- **Auth:** Required
- **ABAC Action:** `users:read`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": { "id": "...", "firstName": "...", "lastName": "...", "username": "...", "email": "...", "roles": [...], "isActive": true }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Invalid ObjectId format |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | User not found |

---

### POST /users

Create a new user (admin-initiated, does not return tokens).

- **Auth:** Required
- **ABAC Action:** `users:create`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `firstName` | string | Yes | 1 - 50 characters |
| `lastName` | string | Yes | 1 - 50 characters |
| `username` | string | Yes | 3 - 30 characters, `/^[a-zA-Z0-9_]+$/` |
| `email` | string | Yes | Valid email address |
| `password` | string | Yes | Min 8 characters, must contain uppercase letter and digit |
| `contactNo` | string | No | -- |
| `roles` | string[] | No | Array of valid ObjectIds |
| `isActive` | boolean | No | -- |

#### Success Response

**Status:** `201 Created`

```json
{
  "success": true,
  "message": "User created successfully",
  "data": { "id": "...", "firstName": "...", "lastName": "...", "username": "...", "email": "...", "roles": [...], "isActive": true }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 409 | Email or username already exists |

---

### PATCH /users/:id

Update an existing user's profile fields.

- **Auth:** Required
- **ABAC Action:** `users:update`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Request Body

All fields are optional. At least one must be provided.

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `firstName` | string | No | 1 - 50 characters |
| `lastName` | string | No | 1 - 50 characters |
| `email` | string | No | Valid email address |
| `contactNo` | string | No | -- |
| `isActive` | boolean | No | -- |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": { "id": "...", "firstName": "...", "lastName": "...", "username": "...", "email": "...", "roles": [...], "isActive": true }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure or invalid ObjectId |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | User not found |

---

### DELETE /users/:id

Soft-delete a user (sets `deletedAt` timestamp). The user record is retained in the database.

- **Auth:** Required
- **ABAC Action:** `users:delete`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "User deleted successfully"
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Invalid ObjectId format |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | User not found |

---

### PATCH /users/:id/assign-roles

Replace all roles assigned to a user. This is a full replacement, not an additive operation.

- **Auth:** Required
- **ABAC Action:** `users:assign-roles`
- **Rate Limit:** User Write (20 req / 1 min per user) + Expensive (5 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `roleIds` | string[] | Yes | Array of valid ObjectIds, min 1 item |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "Roles assigned successfully",
  "data": { "id": "...", "firstName": "...", "roles": [{ "id": "...", "name": "...", "slug": "..." }], ... }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure or invalid ObjectId |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | User or referenced role not found |
| 429 | Rate limit exceeded |

---

### GET /users/:id/policies

Retrieve all policies that apply to a user, including role-specific and global policies.

- **Auth:** Required
- **ABAC Action:** `users:read-policies`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": [
    {
      "id": "...",
      "name": "...",
      "slug": "...",
      "effect": "allow",
      "actions": ["users:read"],
      "conditions": [],
      "fields": null,
      "priority": 0,
      "isGlobal": false,
      "isSystem": false
    }
  ]
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Invalid ObjectId format |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | User not found |

---

## Role Endpoints

All role endpoints require authentication and are subject to ABAC authorization.

---

### GET /roles

List all roles with pagination.

- **Auth:** Required
- **ABAC Action:** `roles:list`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Query Parameters

| Field | Type | Required | Constraints | Default |
|-------|------|----------|-------------|---------|
| `page` | integer | No | Positive integer | 1 |
| `limit` | integer | No | Positive integer, max 100 | 20 |
| `sort` | string | No | Field name, prefix with `-` for descending | -- |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": [
    { "id": "...", "name": "Admin", "slug": "admin", "description": "...", "isSystem": true }
  ],
  "meta": { "total": 5, "page": 1, "limit": 20, "totalPages": 1 }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |

---

### GET /roles/:id

Retrieve a single role by ID.

- **Auth:** Required
- **ABAC Action:** `roles:read`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": { "id": "...", "name": "Admin", "slug": "admin", "description": "...", "isSystem": true }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Invalid ObjectId format |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | Role not found |

---

### POST /roles

Create a new role.

- **Auth:** Required
- **ABAC Action:** `roles:create`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `name` | string | Yes | 1 - 100 characters |
| `slug` | string | Yes | 1 - 100 characters, lowercase alphanumeric and hyphens only (`/^[a-z0-9-]+$/`) |
| `description` | string | No | Max 500 characters |

#### Success Response

**Status:** `201 Created`

```json
{
  "success": true,
  "message": "Role created successfully",
  "data": { "id": "...", "name": "Editor", "slug": "editor", "description": "...", "isSystem": false }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 409 | Slug already exists |

---

### PATCH /roles/:id

Update an existing role. The `slug` field cannot be changed after creation.

- **Auth:** Required
- **ABAC Action:** `roles:update`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `name` | string | No | 1 - 100 characters |
| `description` | string | No | Max 500 characters |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": { "id": "...", "name": "Updated Name", "slug": "editor", "description": "..." }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure or invalid ObjectId |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | Role not found |

---

### DELETE /roles/:id

Delete a role. System roles (`isSystem: true`) cannot be deleted.

- **Auth:** Required
- **ABAC Action:** `roles:delete`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "Role deleted successfully"
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Invalid ObjectId format |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access or system role deletion attempted |
| 404 | Role not found |

---

### PATCH /roles/:id/assign-policies

Add policies to a role. Uses `$addToSet` semantics -- policies are added without removing existing ones. Duplicate policy IDs are ignored.

- **Auth:** Required
- **ABAC Action:** `roles:assign-policies`
- **Rate Limit:** User Write (20 req / 1 min per user) + Expensive (5 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `policyIds` | string[] | Yes | Array of valid ObjectIds, min 1 item |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "Policies assigned successfully",
  "data": { "id": "...", "name": "Editor", "slug": "editor", "policies": [...] }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure or invalid ObjectId |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | Role or referenced policy not found |
| 429 | Rate limit exceeded |

---

## Policy Endpoints

All policy endpoints require authentication and are subject to ABAC authorization.

---

### GET /policies

List all policies with pagination.

- **Auth:** Required
- **ABAC Action:** `policies:list`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Query Parameters

| Field | Type | Required | Constraints | Default |
|-------|------|----------|-------------|---------|
| `page` | integer | No | Positive integer | 1 |
| `limit` | integer | No | Positive integer, max 100 | 20 |
| `sort` | string | No | Field name, prefix with `-` for descending | -- |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": [
    {
      "id": "...",
      "name": "...",
      "slug": "...",
      "effect": "allow",
      "actions": ["users:*"],
      "conditions": [],
      "fields": null,
      "roles": [...],
      "priority": 0,
      "isGlobal": false,
      "isSystem": false
    }
  ],
  "meta": { "total": 10, "page": 1, "limit": 20, "totalPages": 1 }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |

---

### GET /policies/schema

Retrieve the ABAC schema definition including available actions, attributes, operators, and condition presets.

- **Auth:** Required
- **ABAC Action:** `policies:schema`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": {
    "actions": [
      "users:list", "users:read", "users:create", "users:update", "users:delete",
      "users:assign-roles", "users:read-policies",
      "roles:list", "roles:read", "roles:create", "roles:update", "roles:delete",
      "roles:assign-policies",
      "policies:list", "policies:read", "policies:create", "policies:update", "policies:delete",
      "policies:schema"
    ],
    "attributes": ["subject.id", "subject.roles", "subject.isActive", "resource.id", "resource.isActive", "env.params.id", "env.method", "env.path"],
    "operators": ["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$in", "$nin", "$exists", "$regex"],
    "presets": {
      "self-only": { "attribute": "env.params.id", "operator": "$eq", "value": "$subject.id" },
      "active-users-only": { "attribute": "subject.isActive", "operator": "$eq", "value": true },
      "own-resource": { "attribute": "resource.id", "operator": "$eq", "value": "$subject.id" }
    }
  }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |

---

### GET /policies/:id

Retrieve a single policy by ID.

- **Auth:** Required
- **ABAC Action:** `policies:read`
- **Rate Limit:** User Read (60 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": {
    "id": "...",
    "name": "Self Profile Read",
    "slug": "self-profile-read",
    "effect": "allow",
    "actions": ["users:read"],
    "conditions": [{ "attribute": "env.params.id", "operator": "$eq", "value": "$subject.id" }],
    "fields": ["firstName", "lastName", "email", "username", "contactNo"],
    "roles": [],
    "priority": 0,
    "isGlobal": true,
    "isSystem": true
  }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Invalid ObjectId format |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 404 | Policy not found |

---

### POST /policies

Create a new ABAC policy.

- **Auth:** Required
- **ABAC Action:** `policies:create`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Request Body

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `name` | string | Yes | 1 - 200 characters |
| `slug` | string | Yes | 1 - 200 characters, lowercase alphanumeric and hyphens only (`/^[a-z0-9-]+$/`) |
| `description` | string | No | Max 500 characters |
| `effect` | string | Yes | `"allow"` or `"deny"` |
| `actions` | string[] | Yes | Min 1 item. Supports wildcards: `"*"`, `"users:*"`, `"*:read"` |
| `conditions` | object[] | No | Array of condition objects (see below). Default: `[]` |
| `conditionPresets` | string[] | No | Expanded before saving. Valid values: `"self-only"`, `"active-users-only"`, `"own-resource"`. Default: `[]` |
| `fields` | string[] or null | No | Restrict response to listed fields. `null` means all fields. Default: `null` |
| `roles` | string[] | No | Array of Role ObjectIds this policy applies to. Default: `[]` |
| `priority` | integer | No | `>= 0`. Higher priority policies are evaluated first. Default: `0` |
| `isGlobal` | boolean | No | When `true`, policy applies to all users regardless of role. Default: `false` |

**Condition object:**

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `attribute` | string | Yes | Dot-notation path (e.g., `subject.id`, `env.params.id`) |
| `operator` | string | Yes | One of: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$exists`, `$regex` |
| `value` | any | Yes | Static value or dynamic reference prefixed with `$` (e.g., `"$subject.id"`) |

#### Success Response

**Status:** `201 Created`

```json
{
  "success": true,
  "message": "Policy created successfully",
  "data": { "id": "...", "name": "...", "slug": "...", "effect": "allow", "actions": [...], ... }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access |
| 409 | Slug already exists |

---

### PATCH /policies/:id

Update an existing policy. The `slug` field cannot be changed after creation. System policies (`isSystem: true`) cannot be modified.

- **Auth:** Required
- **ABAC Action:** `policies:update`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Request Body

All fields are optional. Same constraints as the create endpoint (excluding `slug`).

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `name` | string | No | 1 - 200 characters |
| `description` | string | No | Max 500 characters |
| `effect` | string | No | `"allow"` or `"deny"` |
| `actions` | string[] | No | Min 1 item if provided |
| `conditions` | object[] | No | Array of condition objects |
| `conditionPresets` | string[] | No | Valid presets: `"self-only"`, `"active-users-only"`, `"own-resource"` |
| `fields` | string[] or null | No | -- |
| `roles` | string[] | No | Array of Role ObjectIds |
| `priority` | integer | No | `>= 0` |
| `isGlobal` | boolean | No | -- |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "data": { "id": "...", "name": "...", "slug": "...", "effect": "allow", ... }
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Validation failure or invalid ObjectId |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access or system policy modification attempted |
| 404 | Policy not found |

---

### DELETE /policies/:id

Delete a policy. System policies (`isSystem: true`) cannot be deleted.

- **Auth:** Required
- **ABAC Action:** `policies:delete`
- **Rate Limit:** User Write (20 req / 1 min per user)

#### Path Parameters

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | Yes | Valid MongoDB ObjectId |

#### Success Response

**Status:** `200 OK`

```json
{
  "success": true,
  "message": "Policy deleted successfully"
}
```

#### Error Responses

| Status | Cause |
|--------|-------|
| 400 | Invalid ObjectId format |
| 401 | Missing or invalid access token |
| 403 | ABAC policy denied access or system policy deletion attempted |
| 404 | Policy not found |
