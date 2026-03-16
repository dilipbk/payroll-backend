# Frontend Developer Guide

Technical documentation for frontend developers integrating with the Payroll API.

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Authentication Flow](#2-authentication-flow)
3. [API Client Setup](#3-api-client-setup)
4. [Complete API Reference](#4-complete-api-reference)
5. [Building a Permission-Aware UI](#5-building-a-permission-aware-ui)
6. [Building a Policy Management UI](#6-building-a-policy-management-ui)
7. [Building a Role Management UI](#7-building-a-role-management-ui)
8. [Building a User Management UI](#8-building-a-user-management-ui)
9. [Error Handling in the UI](#9-error-handling-in-the-ui)
10. [Appendix](#10-appendix)

---

## 1. Getting Started

### 1.1 Base URL and API Versioning

All API endpoints are prefixed with `/api/v1`.

| Environment | Base URL |
|-------------|----------|
| Local | `http://localhost:8080/api/v1` |
| Docker | `http://localhost:8080/api/v1` |
| Production | `{HOST}/api/v1` |

Requirements for all requests:

- **Protected endpoints** require the `Authorization: Bearer {accessToken}` header.
- **Request bodies** must use `Content-Type: application/json`.
- All dates are returned as ISO 8601 strings (e.g., `"2026-03-16T12:00:00.000Z"`).
- All entity IDs are MongoDB ObjectId strings (24-character hex).

### 1.2 Response Format

Every response from the API follows a consistent envelope structure. This makes it straightforward to write generic response handlers on the frontend.

**Success response:**

```json
{
  "success": true,
  "message": "Users retrieved successfully",
  "data": [ ... ],
  "meta": {
    "total": 42,
    "page": 1,
    "limit": 20,
    "totalPages": 3
  }
}
```

**Error response:**

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "email", "message": "Invalid email address" },
    { "field": "password", "message": "Password must be at least 8 characters" }
  ]
}
```

**TypeScript interfaces for all responses:**

```typescript
interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T | null;
  meta?: PaginationMeta;
}

interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

interface ApiError {
  success: false;
  message: string;
  errors?: Array<{ field: string; message: string }>;
}
```

The `meta` field is only present on paginated list endpoints. Single-resource endpoints return `data` as an object. Delete endpoints return `data` as `null`.

### 1.3 TypeScript Interfaces for All Entities

Use these interfaces throughout your frontend application. They match the exact shape of data returned by the API.

```typescript
interface User {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  username: string;
  email: string;
  emailVerifiedAt: string | null;
  profilePhoto: string | null;
  roles: Array<{ id: string; name: string; slug: string }>;
  isActive: boolean;
  contactNo: string | null;
  lastLoginIp: string | null;
  lastLoginDate: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Role {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

interface PolicyCondition {
  attribute: string;
  operator: string;
  value: unknown;
}

interface Policy {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  effect: "allow" | "deny";
  actions: string[];
  conditions: PolicyCondition[];
  fields: string[] | null;
  roles: Array<{ id: string; name: string; slug: string }>;
  priority: number;
  isSystem: boolean;
  isGlobal: boolean;
  createdAt: string;
  updatedAt: string;
}

interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}
```

**Notes:**

- `id` is always a string (the backend transforms MongoDB `_id` to `id` in JSON serialization).
- `fullName` is a virtual field computed from `firstName` and `lastName`.
- `roles` on the User object are populated with `id`, `name`, and `slug` (not full Role objects).
- `fields` on Policy is `null` when unrestricted, or an array of allowed field names.

---

## 2. Authentication Flow

The API uses a dual JWT token system: a short-lived access token for authorization and a longer-lived refresh token for session continuity.

### 2.1 Login

**Endpoint:** `POST /api/v1/auth/login`

**Request:**

```typescript
const response = await api.post<ApiResponse<AuthResponse>>("/auth/login", {
  username: "john_doe",
  password: "SecurePass1",
});

const { user, accessToken, refreshToken } = response.data.data!;
```

**Response (200):** `ApiResponse<AuthResponse>`

**Error scenarios:**

| Status | Message | Cause |
|--------|---------|-------|
| 400 | Validation error details | Missing or invalid fields |
| 401 | "Invalid credentials" | Wrong username or password |
| 401 | "Account locked. Try again in X minutes" | 5+ failed login attempts |
| 429 | "Too many requests" | Rate limit exceeded (10 per 15min) |

Account lockout resets automatically after 15 minutes.

### 2.2 Registration

**Endpoint:** `POST /api/v1/auth/register`

**Request:**

```typescript
const response = await api.post<ApiResponse<AuthResponse>>("/auth/register", {
  firstName: "John",       // 1-50 characters
  lastName: "Doe",         // 1-50 characters
  username: "john_doe",    // 3-30 chars, alphanumeric + underscore only
  email: "john@example.com",
  password: "SecurePass1", // min 8 chars, 1+ uppercase, 1+ number
  contactNo: "+1234567890", // optional
});

const { user, accessToken, refreshToken } = response.data.data!;
```

**Response (201):** `ApiResponse<AuthResponse>`

**Validation rules:**

| Field | Rule |
|-------|------|
| `firstName` | Required, 1-50 characters |
| `lastName` | Required, 1-50 characters |
| `username` | Required, 3-30 characters, pattern: `/^[a-zA-Z0-9_]+$/` |
| `email` | Required, valid email format |
| `password` | Required, min 8 characters, at least 1 uppercase letter, at least 1 number |
| `contactNo` | Optional, string |

**Error scenarios:**

| Status | Message | Cause |
|--------|---------|-------|
| 400 | Field-level validation errors | Invalid input |
| 409 | "Email already in use" | Duplicate email |
| 409 | "Username already taken" | Duplicate username |
| 429 | "Too many requests" | Rate limit exceeded |

### 2.3 Token Storage Strategy

Proper token storage is critical for security.

| Token | Storage Location | Lifetime | Why |
|-------|-----------------|----------|-----|
| Access token | In-memory variable (JS state/context) | 15 minutes | Prevents XSS access |
| Refresh token | httpOnly cookie or encrypted storage | 7 days | Survives page reloads |

**Security rules:**

- NEVER store access tokens in `localStorage` or `sessionStorage`. These are vulnerable to XSS attacks.
- Refresh tokens rotate on every use. The old token is immediately invalidated.
- If a refresh token is reused (replay attack), ALL tokens for that user are revoked.

### 2.4 Token Refresh Flow

**Endpoint:** `POST /api/v1/auth/refresh-token`

```typescript
const response = await api.post<ApiResponse<TokenPair>>("/auth/refresh-token", {
  refreshToken: currentRefreshToken,
});

const { accessToken, refreshToken } = response.data.data!;
// CRITICAL: Update BOTH tokens in your storage
```

**Response (200):** `ApiResponse<TokenPair>`

**Critical behavior:**

- The old refresh token is invalidated immediately upon successful refresh.
- You MUST replace your stored refresh token with the new one from the response.
- If you send an already-used refresh token, the server revokes ALL tokens for that user as a security measure. The user must log in again.

**Error scenarios:**

| Status | Message | Action |
|--------|---------|--------|
| 400 | Validation error | Check request body |
| 401 | "Invalid refresh token" | Redirect to login |
| 401 | "Refresh token already used -- all tokens revoked" | Redirect to login |

### 2.5 Logout

**Endpoint:** `POST /api/v1/auth/logout` (requires Authorization header)

```typescript
await api.post("/auth/logout");
clearTokens(); // Clear all stored tokens on the frontend
```

**Response (200):** `ApiResponse<null>` with message "Logged out successfully"

Always clear tokens from the frontend regardless of whether the API call succeeds.

### 2.6 Get Current User

**Endpoint:** `GET /api/v1/auth/me` (requires Authorization header)

```typescript
const response = await api.get<ApiResponse<{ user: User }>>("/auth/me");
const user = response.data.data!.user;
```

**Response (200):** `ApiResponse<{ user: User }>`

Use this endpoint on application startup to:

1. Verify the stored access token is still valid.
2. Load the current user's profile data and roles.
3. Fetch initial data needed for permission-aware UI rendering.

### 2.7 Session Management Implementation

Below is a complete axios-based API client with automatic token refresh, request queuing, and error handling. This is production-ready code you can adapt for your frontend.

```typescript
import axios, { type AxiosRequestConfig, type AxiosError } from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:8080/api/v1";

// ----------------------------------------------------------------
// Token state (in-memory only -- never persisted to localStorage)
// ----------------------------------------------------------------
let accessToken: string | null = null;
let refreshToken: string | null = null;

// ----------------------------------------------------------------
// Refresh mutex and queued requests
// ----------------------------------------------------------------
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}> = [];

function processQueue(error: unknown, token: string | null) {
  failedQueue.forEach((prom) => {
    if (error) prom.reject(error);
    else prom.resolve(token!);
  });
  failedQueue = [];
}

// ----------------------------------------------------------------
// Public helpers for login/logout flows
// ----------------------------------------------------------------
export function setTokens(access: string, refresh: string) {
  accessToken = access;
  refreshToken = refresh;
}

export function clearTokens() {
  accessToken = null;
  refreshToken = null;
}

// ----------------------------------------------------------------
// Axios instance
// ----------------------------------------------------------------
const api = axios.create({ baseURL: API_BASE_URL });

// Attach access token to every outgoing request
api.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

// Handle 401 responses with automatic token refresh
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as AxiosRequestConfig & {
      _retry?: boolean;
    };

    if (error.response?.status === 401 && !originalRequest._retry) {
      // If a refresh is already in progress, queue this request
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({
            resolve: (token: string) => {
              originalRequest.headers = {
                ...originalRequest.headers,
                Authorization: `Bearer ${token}`,
              };
              resolve(api(originalRequest));
            },
            reject,
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        // Use a raw axios call (not the api instance) to avoid interceptor loops
        const { data } = await axios.post(
          `${API_BASE_URL}/auth/refresh-token`,
          { refreshToken },
        );
        const newAccess = data.data.accessToken;
        const newRefresh = data.data.refreshToken;

        setTokens(newAccess, newRefresh);
        processQueue(null, newAccess);

        originalRequest.headers = {
          ...originalRequest.headers,
          Authorization: `Bearer ${newAccess}`,
        };
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        clearTokens();
        window.location.href = "/login";
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);

export default api;
```

**How to use in your application:**

```typescript
import api, { setTokens, clearTokens } from "./lib/api";

// On login
async function login(username: string, password: string) {
  const { data } = await api.post("/auth/login", { username, password });
  setTokens(data.data.accessToken, data.data.refreshToken);
  return data.data.user;
}

// On logout
async function logout() {
  try {
    await api.post("/auth/logout");
  } finally {
    clearTokens();
  }
}

// Fetching protected data (token attached automatically)
async function fetchUsers(page = 1, limit = 20) {
  const { data } = await api.get("/users", { params: { page, limit } });
  return { users: data.data, meta: data.meta };
}
```

---

## 3. API Client Setup

### 3.1 Error Handling Patterns

Map HTTP status codes to consistent UI behaviors across your application.

| Status | Meaning | Frontend Action |
|--------|---------|----------------|
| 400 | Validation failed | Show field-level errors inline on the form |
| 401 | Unauthorized | Auto-refresh token or redirect to login |
| 403 | Forbidden (ABAC denial) | Show "Access denied" toast/notification |
| 404 | Resource not found | Show "Not found" message or redirect |
| 409 | Conflict (duplicate) | Show "Already exists" inline on the conflicting field |
| 429 | Rate limited | Show "Too many requests, try again later" with countdown |

**Utility function for extracting field-level errors:**

```typescript
import type { AxiosError } from "axios";

function extractFieldErrors(
  error: AxiosError<ApiError>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (error.response?.data?.errors) {
    for (const err of error.response.data.errors) {
      errors[err.field] = err.message;
    }
  }
  return errors;
}
```

**Usage with a form library (React Hook Form example):**

```typescript
try {
  await api.post("/users", formData);
} catch (error) {
  if (axios.isAxiosError(error) && error.response?.status === 400) {
    const fieldErrors = extractFieldErrors(error as AxiosError<ApiError>);
    Object.entries(fieldErrors).forEach(([field, message]) => {
      setError(field as keyof FormData, { message });
    });
  }
}
```

### 3.2 Rate Limit Awareness

The API enforces rate limits at multiple levels. Responses include standard rate limit headers.

**Rate limit response headers (draft-7 format):**

| Header | Description |
|--------|-------------|
| `RateLimit-Limit` | Maximum requests allowed in the window |
| `RateLimit-Remaining` | Requests remaining in the current window |
| `RateLimit-Reset` | Seconds until the rate limit window resets |

**Rate limits by endpoint category:**

| Category | Limit | Window | Key | Frontend Recommendation |
|----------|-------|--------|-----|------------------------|
| Global | 100 | 15 min | IP | Unlikely to hit in normal use |
| Auth (login/register) | 10 | 15 min | IP + endpoint | Show lockout warning after 7 attempts |
| Refresh | 30 | 15 min | IP | Handle in interceptor |
| Read (GET) | 60 | 1 min | User ID | Debounce search/filter inputs |
| Write (POST/PATCH/DELETE) | 20 | 1 min | User ID | Disable submit button after save |
| Expensive (assign-*) | 5 | 1 min | User ID | Show confirmation dialog before action |

**Handling 429 responses:**

```typescript
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 429) {
      const resetSeconds = Number(
        error.response.headers["ratelimit-reset"] || 60,
      );
      // Show a toast with countdown
      showToast(`Too many requests. Try again in ${resetSeconds} seconds.`);
    }
    return Promise.reject(error);
  },
);
```

**Frontend best practices to stay within limits:**

- Debounce search inputs (300-500ms delay before firing requests).
- Disable form submit buttons immediately on click; re-enable on response.
- Cache GET responses where appropriate (roles list, policy schema).
- Show a confirmation dialog before expensive operations (role/policy assignment).

---

## 4. Complete API Reference

### 4.1 Auth Endpoints

These endpoints are public (no Authorization header required), except for `/auth/logout` and `/auth/me`.

#### POST /api/v1/auth/login

No auth required. Rate limited: authLimiter (10 per 15min).

```typescript
// Request
{
  username: string;
  password: string;
}

// Response 200
ApiResponse<{
  user: User;
  accessToken: string;
  refreshToken: string;
}>
```

Errors: 400 (validation), 401 ("Invalid credentials" or "Account locked. Try again in X minutes"), 429

#### POST /api/v1/auth/register

No auth required. Rate limited: authLimiter (10 per 15min).

```typescript
// Request
{
  firstName: string;    // 1-50 chars
  lastName: string;     // 1-50 chars
  username: string;     // 3-30 chars, /^[a-zA-Z0-9_]+$/
  email: string;        // valid email
  password: string;     // min 8, 1+ uppercase, 1+ number
  contactNo?: string;
}

// Response 201
ApiResponse<{
  user: User;
  accessToken: string;
  refreshToken: string;
}>
```

Errors: 400 (validation), 409 ("Email already in use" or "Username already taken"), 429

#### POST /api/v1/auth/refresh-token

No auth required. Rate limited: refreshLimiter (30 per 15min).

```typescript
// Request
{
  refreshToken: string;
}

// Response 200
ApiResponse<{
  accessToken: string;
  refreshToken: string;
}>
```

Errors: 400 (validation), 401 ("Invalid refresh token" or "Refresh token already used -- all tokens revoked")

#### POST /api/v1/auth/logout

Auth required. No specific rate limiter.

```typescript
// No request body required

// Response 200
ApiResponse<null>
// message: "Logged out successfully"
```

#### GET /api/v1/auth/me

Auth required. No specific rate limiter.

```typescript
// No request body

// Response 200
ApiResponse<{ user: User }>
```

---

### 4.2 User Endpoints

All user endpoints require authentication and are subject to ABAC policy evaluation.

#### GET /api/v1/users

Action: `users:list`

```typescript
// Query parameters
{
  page?: number;   // default: 1
  limit?: number;  // default: 20, max: 100
  sort?: string;   // e.g., "-createdAt" (prefix "-" for descending)
}

// Response 200
ApiResponse<User[]>
// Includes meta: PaginationMeta
```

**Example:**

```typescript
const { data } = await api.get<ApiResponse<User[]>>("/users", {
  params: { page: 1, limit: 20, sort: "-createdAt" },
});

const users = data.data!;
const { total, page, limit, totalPages } = data.meta!;
```

#### GET /api/v1/users/:id

Action: `users:read`

```typescript
// Response 200
ApiResponse<User>
```

Errors: 400 (invalid ObjectId format), 404 (user not found)

```typescript
const { data } = await api.get<ApiResponse<User>>(`/users/${userId}`);
const user = data.data!;
```

#### POST /api/v1/users

Action: `users:create`

```typescript
// Request
{
  firstName: string;    // 1-50
  lastName: string;     // 1-50
  username: string;     // 3-30, /^[a-zA-Z0-9_]+$/
  email: string;        // valid email
  password: string;     // min 8, 1+ uppercase, 1+ number
  contactNo?: string;
  roles?: string[];     // array of Role ObjectIds
  isActive?: boolean;
}

// Response 201
ApiResponse<User>
```

Errors: 400 (validation), 409 (duplicate email or username)

#### PATCH /api/v1/users/:id

Action: `users:update`

```typescript
// Request (all fields optional)
{
  firstName?: string;
  lastName?: string;
  email?: string;
  contactNo?: string;
  isActive?: boolean;
}

// Response 200
ApiResponse<User>
```

Errors: 400 (validation), 404 (user not found)

Note: `username` and `password` cannot be changed via this endpoint.

#### DELETE /api/v1/users/:id

Action: `users:delete`

```typescript
// Response 200
ApiResponse<null>
// message: "User deleted successfully"
```

This performs a soft delete. The user record is retained in the database but excluded from list queries.

#### PATCH /api/v1/users/:id/assign-roles

Action: `users:assign-roles`. Rate limited: expensive (5 per minute).

```typescript
// Request
{
  roleIds: string[];  // minimum 1 ObjectId
}

// Response 200
ApiResponse<User>
// Returns the user with updated roles array
```

**Example:**

```typescript
const { data } = await api.patch<ApiResponse<User>>(
  `/users/${userId}/assign-roles`,
  { roleIds: [roleId1, roleId2] },
);
```

#### GET /api/v1/users/:id/policies

Action: `users:read-policies`

```typescript
// Response 200
ApiResponse<Policy[]>
// All applicable policies: role-specific + global policies
```

Use this to load the effective policies for a user, which can then drive client-side permission checks.

---

### 4.3 Role Endpoints

All role endpoints require authentication and ABAC authorization.

#### GET /api/v1/roles

Action: `roles:list`

```typescript
// Query parameters
{ page?: number; limit?: number; sort?: string }

// Response 200
ApiResponse<Role[]>  // with meta: PaginationMeta
```

#### GET /api/v1/roles/:id

Action: `roles:read`

```typescript
// Response 200
ApiResponse<Role>
```

Errors: 400 (invalid ObjectId), 404

#### POST /api/v1/roles

Action: `roles:create`

```typescript
// Request
{
  name: string;          // 1-100 characters
  slug: string;          // 1-100 characters, /^[a-z0-9-]+$/
  description?: string;  // max 500 characters
}

// Response 201
ApiResponse<Role>
```

Errors: 400 (validation), 409 (duplicate name or slug)

#### PATCH /api/v1/roles/:id

Action: `roles:update`

```typescript
// Request (all fields optional)
{
  name?: string;
  description?: string;
}

// Response 200
ApiResponse<Role>
```

System roles (where `isSystem: true`) cannot be modified. The API returns 403 if attempted.

#### DELETE /api/v1/roles/:id

Action: `roles:delete`

```typescript
// Response 200
ApiResponse<null>
```

System roles cannot be deleted (403). This is a soft delete.

#### PATCH /api/v1/roles/:id/assign-policies

Action: `roles:assign-policies`. Rate limited: expensive (5 per minute).

```typescript
// Request
{
  policyIds: string[];  // minimum 1 ObjectId
}

// Response 200
ApiResponse<Role>
```

---

### 4.4 Policy Endpoints

All policy endpoints require authentication and ABAC authorization.

#### GET /api/v1/policies

Action: `policies:list`

```typescript
// Query parameters
{ page?: number; limit?: number; sort?: string }

// Response 200
ApiResponse<Policy[]>  // with meta: PaginationMeta
```

#### GET /api/v1/policies/schema

Action: `policies:schema`

This is the key endpoint for building dynamic policy creation forms. It returns all available actions, attributes, operators, and condition presets.

```typescript
// Response 200
ApiResponse<{
  actions: string[];
  attributes: Array<{
    path: string;
    type: string;
    description: string;
    category: string;
  }>;
  operators: Array<{
    key: string;
    description: string;
    valueType: string;
  }>;
  presets: Record<string, {
    name: string;
    description: string;
    conditions: PolicyCondition[];
  }>;
}>
```

**Example response data:**

```json
{
  "actions": ["users:list", "users:read", "users:create", "..."],
  "attributes": [
    {
      "path": "subject.id",
      "type": "ObjectId",
      "description": "The requesting user's ID",
      "category": "subject"
    },
    {
      "path": "env.params.id",
      "type": "string",
      "description": "The :id route parameter",
      "category": "env"
    }
  ],
  "operators": [
    { "key": "$eq", "description": "Equals", "valueType": "any" },
    { "key": "$in", "description": "In array", "valueType": "array" }
  ],
  "presets": {
    "self-only": {
      "name": "Self Only",
      "description": "Restricts access to the user's own resource",
      "conditions": [
        { "attribute": "env.params.id", "operator": "$eq", "value": "$subject.id" }
      ]
    }
  }
}
```

Cache this response on the frontend -- it changes infrequently.

#### GET /api/v1/policies/:id

Action: `policies:read`

```typescript
// Response 200
ApiResponse<Policy>
```

Errors: 400 (invalid ObjectId), 404

#### POST /api/v1/policies

Action: `policies:create`

```typescript
// Request
{
  name: string;                // 1-200 characters
  slug: string;                // 1-200 characters, /^[a-z0-9-]+$/
  description?: string;        // max 500 characters
  effect: "allow" | "deny";
  actions: string[];           // min 1 item, supports wildcards: *, users:*, *:read
  conditions?: Array<{
    attribute: string;
    operator: string;
    value: unknown;
  }>;
  conditionPresets?: string[]; // e.g., ["self-only", "active-users-only", "own-resource"]
  fields?: string[] | null;
  roles?: string[];            // array of Role ObjectIds
  priority?: number;           // default: 0, higher = evaluated first
  isGlobal?: boolean;          // default: false
}

// Response 201
ApiResponse<Policy>
```

**Notes on `conditionPresets`:**

When you send `conditionPresets`, the backend expands them into conditions and merges them with any explicit `conditions` you provide. This simplifies the API call for common patterns.

```typescript
// Using a preset (simpler)
await api.post("/policies", {
  name: "Self Profile Read",
  slug: "self-profile-read",
  effect: "allow",
  actions: ["users:read"],
  conditionPresets: ["self-only"],
});

// Equivalent manual conditions
await api.post("/policies", {
  name: "Self Profile Read",
  slug: "self-profile-read",
  effect: "allow",
  actions: ["users:read"],
  conditions: [
    { attribute: "env.params.id", operator: "$eq", value: "$subject.id" },
  ],
});
```

#### PATCH /api/v1/policies/:id

Action: `policies:update`

Same fields as create, all optional. System policies (`isSystem: true`) cannot be modified (403).

```typescript
// Response 200
ApiResponse<Policy>
```

#### DELETE /api/v1/policies/:id

Action: `policies:delete`

```typescript
// Response 200
ApiResponse<null>
```

System policies cannot be deleted (403). This is a soft delete.

---

## 5. Building a Permission-Aware UI

The ABAC (Attribute-Based Access Control) system controls what each user can do. This section explains how to use policy data on the frontend to build responsive, permission-aware interfaces.

### 5.1 Understanding What the Frontend Can Know

There are three sources of permission-related data:

| Source | Endpoint | Data |
|--------|----------|------|
| User's roles | Login response or `GET /auth/me` | `user.roles[]` |
| Effective policies | `GET /users/:id/policies` | All applicable policies |
| Policy schema | `GET /policies/schema` | Actions, attributes, operators, presets |

**Recommended initialization flow:**

```typescript
async function initializePermissions(userId: string) {
  const [policiesRes, schemaRes] = await Promise.all([
    api.get<ApiResponse<Policy[]>>(`/users/${userId}/policies`),
    api.get<ApiResponse<PolicySchema>>("/policies/schema"),
  ]);

  return {
    policies: policiesRes.data.data!,
    schema: schemaRes.data.data!,
  };
}
```

### 5.2 Client-Side Permission Checking

The following utility mimics the backend's deny-overrides algorithm. It lets you check whether a user can perform a specific action based on their loaded policies.

```typescript
interface ClientPolicy {
  effect: "allow" | "deny";
  actions: string[];
  conditions: PolicyCondition[];
  fields: string[] | null;
  priority: number;
}

/**
 * Check if an action string matches any of the given patterns.
 * Supports wildcards: "*" (everything), "users:*" (resource), "*:read" (action type).
 */
function matchesAction(action: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    if (pattern === "*") return true;
    if (pattern === action) return true;
    if (pattern.includes("*")) {
      const regex = new RegExp(
        "^" + pattern.replace(/\*/g, "[^:]*") + "$",
      );
      if (regex.test(action)) return true;
    }
  }
  return false;
}

/**
 * Evaluate whether a user can perform an action based on their policies.
 * Returns the permission decision and any field-level restrictions.
 *
 * IMPORTANT: This is for UI convenience only. The backend always performs
 * the authoritative permission check.
 */
function canUser(
  policies: ClientPolicy[],
  action: string,
): { allowed: boolean; fields: string[] | null } {
  // Sort by priority descending (higher priority evaluated first)
  const sorted = [...policies].sort((a, b) => b.priority - a.priority);

  const allowedPolicies: ClientPolicy[] = [];

  for (const policy of sorted) {
    if (!matchesAction(action, policy.actions)) continue;

    // Skip condition-based policies on the frontend
    // (conditions depend on runtime context like target resource ID)
    if (policy.conditions.length > 0) continue;

    // Deny policies short-circuit: if any deny matches, access is denied
    if (policy.effect === "deny") return { allowed: false, fields: null };

    if (policy.effect === "allow") allowedPolicies.push(policy);
  }

  if (allowedPolicies.length === 0) return { allowed: false, fields: null };

  // Merge field restrictions from all matching allow policies
  let mergedFields: string[] | null = null;
  const fieldSet = new Set<string>();
  let hasUnrestricted = false;

  for (const policy of allowedPolicies) {
    if (policy.fields === null) {
      hasUnrestricted = true;
      break;
    }
    for (const field of policy.fields) fieldSet.add(field);
  }

  if (!hasUnrestricted && fieldSet.size > 0) {
    mergedFields = [...fieldSet];
  }

  return { allowed: true, fields: mergedFields };
}
```

**Why conditions are skipped on the frontend:**

Conditions like `{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }` depend on request-time context (which user is being viewed, what resource is targeted). The frontend cannot reliably evaluate these without replicating the full request context. The backend handles this authoritatively.

### 5.3 Hiding/Showing UI Elements

Create a wrapper component to conditionally render UI elements based on permissions.

**React example:**

```tsx
import { useMemo } from "react";

function CanAccess({
  action,
  children,
  fallback = null,
}: {
  action: string;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const { policies } = useAuth(); // from your auth context
  const { allowed } = useMemo(
    () => canUser(policies, action),
    [policies, action],
  );
  return allowed ? <>{children}</> : <>{fallback}</>;
}
```

**Usage in components:**

```tsx
// Navigation
<nav>
  <Link to="/dashboard">Dashboard</Link>
  <CanAccess action="users:list">
    <Link to="/users">Users</Link>
  </CanAccess>
  <CanAccess action="roles:list">
    <Link to="/roles">Roles</Link>
  </CanAccess>
  <CanAccess action="policies:list">
    <Link to="/policies">Policies</Link>
  </CanAccess>
</nav>

// Action buttons
<CanAccess action="users:create">
  <button onClick={openCreateUserModal}>Add User</button>
</CanAccess>

// Table row actions
<CanAccess action="users:update">
  <button onClick={() => editUser(user.id)}>Edit</button>
</CanAccess>
<CanAccess action="users:delete">
  <button onClick={() => deleteUser(user.id)}>Delete</button>
</CanAccess>
```

**Where to apply permission checks:**

- Navigation menu items
- Action buttons (create, edit, delete)
- Form fields (show/hide based on field restrictions)
- Table action columns
- Page-level access (redirect if no access to any action on the page)

### 5.4 Handling Field-Level Restrictions

When a policy restricts which fields a user can access for an action, the `fields` array tells you exactly which fields are permitted.

```typescript
const { allowed, fields } = canUser(policies, "users:update");

// fields = ["firstName", "lastName", "email", "contactNo"]  -- restricted
// fields = null                                               -- unrestricted

const isFieldAllowed = (fieldName: string): boolean => {
  return fields === null || fields.includes(fieldName);
};
```

**Form field example:**

```tsx
function UserEditForm({ user }: { user: User }) {
  const { policies } = useAuth();
  const { fields } = canUser(policies, "users:update");

  const isAllowed = (name: string) => fields === null || fields.includes(name);

  return (
    <form>
      {isAllowed("firstName") && (
        <input name="firstName" defaultValue={user.firstName} />
      )}
      {isAllowed("lastName") && (
        <input name="lastName" defaultValue={user.lastName} />
      )}
      {isAllowed("email") && (
        <input name="email" defaultValue={user.email} />
      )}
      {isAllowed("contactNo") && (
        <input name="contactNo" defaultValue={user.contactNo ?? ""} />
      )}
      {isAllowed("isActive") && (
        <label>
          <input type="checkbox" name="isActive" defaultChecked={user.isActive} />
          Active
        </label>
      )}
    </form>
  );
}
```

Even if a field is hidden on the frontend, the backend enforces field restrictions. If a restricted field is sent in the request body, it is silently ignored.

---

## 6. Building a Policy Management UI

Policies are the core of the ABAC system. A well-designed policy management interface helps administrators define fine-grained access rules.

### 6.1 Fetching the Schema

`GET /api/v1/policies/schema` returns everything needed to build a dynamic policy form.

```typescript
interface PolicySchema {
  actions: string[];
  attributes: Array<{
    path: string;
    type: string;
    description: string;
    category: string; // "subject" | "env" | "resource"
  }>;
  operators: Array<{
    key: string;
    description: string;
    valueType: string;
  }>;
  presets: Record<
    string,
    {
      name: string;
      description: string;
      conditions: PolicyCondition[];
    }
  >;
}

// Fetch and cache on app initialization
const schemaResponse = await api.get<ApiResponse<PolicySchema>>(
  "/policies/schema",
);
const schema = schemaResponse.data.data!;
```

**What the schema provides:**

| Field | Count | Purpose |
|-------|-------|---------|
| `actions` | 19 | All available actions for the actions multi-select |
| `attributes` | 8 | Context attributes for condition builders, grouped by category |
| `operators` | 10 | Comparison operators for condition evaluation |
| `presets` | 3 | Named condition templates for quick policy setup |

### 6.2 Policy Creation Form Design

Recommended form layout with six sections:

**Section 1: Basic Info**

```tsx
<input name="name" label="Policy Name" required />
<input name="slug" label="Slug" required hint="Auto-generated from name" />
<textarea name="description" label="Description" maxLength={500} />
```

Generate the slug automatically from the name:

```typescript
function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
```

**Section 2: Effect**

```tsx
<select name="effect">
  <option value="allow">Allow (grants access)</option>
  <option value="deny">Deny (blocks access)</option>
</select>
```

Color-code the effect: green for allow, red for deny. This provides immediate visual clarity when scanning a list of policies.

**Section 3: Actions**

Group actions by resource prefix for easier selection.

```typescript
function groupActionsByResource(actions: string[]): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  for (const action of actions) {
    const [resource] = action.split(":");
    if (!groups[resource]) groups[resource] = [];
    groups[resource].push(action);
  }
  return groups;
}

// Result:
// {
//   users: ["users:list", "users:read", "users:create", ...],
//   roles: ["roles:list", "roles:read", "roles:create", ...],
//   policies: ["policies:list", "policies:read", ...]
// }
```

Provide "select all for resource" checkboxes and a wildcard `*` option for full access.

**Section 4: Conditions**

Build a dynamic condition row builder using the schema data.

```tsx
function ConditionRow({
  schema,
  value,
  onChange,
}: {
  schema: PolicySchema;
  value: PolicyCondition;
  onChange: (updated: PolicyCondition) => void;
}) {
  // Group attributes by category for the dropdown
  const groupedAttributes = groupBy(schema.attributes, "category");

  return (
    <div className="condition-row">
      {/* Attribute dropdown grouped by category */}
      <select
        value={value.attribute}
        onChange={(e) => onChange({ ...value, attribute: e.target.value })}
      >
        {Object.entries(groupedAttributes).map(([category, attrs]) => (
          <optgroup key={category} label={category}>
            {attrs.map((attr) => (
              <option key={attr.path} value={attr.path}>
                {attr.path} -- {attr.description}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {/* Operator dropdown */}
      <select
        value={value.operator}
        onChange={(e) => onChange({ ...value, operator: e.target.value })}
      >
        {schema.operators.map((op) => (
          <option key={op.key} value={op.key}>
            {op.key} -- {op.description}
          </option>
        ))}
      </select>

      {/* Value input (type varies by operator) */}
      <input
        value={String(value.value)}
        onChange={(e) => onChange({ ...value, value: e.target.value })}
        placeholder="Value or $subject.id"
      />
    </div>
  );
}
```

Alternatively, offer quick-select presets:

```tsx
<fieldset>
  <legend>Condition Presets (optional)</legend>
  {Object.entries(schema.presets).map(([key, preset]) => (
    <label key={key}>
      <input
        type="checkbox"
        checked={selectedPresets.includes(key)}
        onChange={() => togglePreset(key)}
      />
      {preset.name} -- {preset.description}
    </label>
  ))}
</fieldset>
```

**Section 5: Field Restrictions**

Only relevant for `allow` policies. Allow administrators to specify which fields are accessible.

```tsx
{effect === "allow" && (
  <div>
    <label>Field Restrictions (leave empty for unrestricted)</label>
    <TagInput
      value={fields}
      onChange={setFields}
      placeholder="e.g., firstName, lastName, email"
    />
  </div>
)}
```

**Section 6: Assignment and Priority**

```tsx
<MultiSelect
  name="roles"
  label="Assign to Roles"
  options={roles.map((r) => ({ value: r.id, label: r.name }))}
/>
<input type="number" name="priority" label="Priority" defaultValue={0} />
<label>
  <input type="checkbox" name="isGlobal" />
  Global policy (applies to all users regardless of roles)
</label>
```

### 6.3 Policy List and Edit UI

**Table columns:**

| Column | Display |
|--------|---------|
| Name | Plain text, clickable to view/edit |
| Effect | Color-coded badge: green "Allow" or red "Deny" |
| Actions | Truncated list with tooltip showing all actions |
| Roles | Comma-separated role names or "Global" badge |
| Priority | Numeric value |
| System | Badge if `isSystem: true` |

**Important UI rules:**

- Disable edit and delete buttons for policies where `isSystem: true`.
- Show a visual indicator (lock icon or "System" badge) for system policies.
- Sort by priority descending by default so higher-priority policies appear first.

---

## 7. Building a Role Management UI

### 7.1 Role CRUD

Roles are simple entities with a name, slug, and description. The primary complexity is in their relationship with policies.

**Create/Edit form fields:**

| Field | Type | Validation |
|-------|------|------------|
| `name` | Text input | 1-100 characters, required |
| `slug` | Text input | 1-100 characters, lowercase + hyphens + numbers only (`/^[a-z0-9-]+$/`), required |
| `description` | Textarea | Max 500 characters, optional |

Auto-generate the slug from the name on create:

```typescript
function toRoleSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
```

**Role list table:**

| Column | Display |
|--------|---------|
| Name | Role name |
| Slug | Monospace text |
| Description | Truncated with tooltip |
| System | Badge if `isSystem: true` |
| Actions | Edit, Delete (disabled for system roles) |

System roles (e.g., Admin) cannot be edited or deleted. The API returns 403 if attempted. Disable these buttons in the UI and show a tooltip explaining why.

### 7.2 Role-Policy Assignment

Use `PATCH /api/v1/roles/:id/assign-policies` to assign policies to a role.

```typescript
async function assignPoliciesToRole(
  roleId: string,
  policyIds: string[],
) {
  const { data } = await api.patch<ApiResponse<Role>>(
    `/roles/${roleId}/assign-policies`,
    { policyIds },
  );
  return data.data!;
}
```

**UI pattern:** Render a multi-select or checkbox list of all available policies. For each policy, display:

- Policy name
- Effect (color-coded: green/red)
- Actions summary (truncated)
- Whether it is a global policy (global policies apply regardless of role assignment)

### 7.3 Role-User Assignment

Use `PATCH /api/v1/users/:id/assign-roles` to assign roles to a user.

```typescript
async function assignRolesToUser(userId: string, roleIds: string[]) {
  const { data } = await api.patch<ApiResponse<User>>(
    `/users/${userId}/assign-roles`,
    { roleIds },
  );
  return data.data!;
}
```

**UI pattern:** Render available roles as checkboxes or a multi-select dropdown. Show role name and description. Pre-select the user's current roles.

This endpoint is rate-limited as "expensive" (5 per minute). Consider showing a confirmation dialog before submission.

---

## 8. Building a User Management UI

### 8.1 User List Page

**Paginated table with the following columns:**

| Column | Display |
|--------|---------|
| Name | `fullName` (virtual field) |
| Username | Monospace text |
| Email | Plain text |
| Roles | Array of badges/chips |
| Status | `isActive` as a colored badge (green/red) or toggle switch |
| Actions | View, Edit, Delete buttons |

**Pagination and sorting:**

```typescript
async function fetchUsers(
  page = 1,
  limit = 20,
  sort = "-createdAt",
) {
  const { data } = await api.get<ApiResponse<User[]>>("/users", {
    params: { page, limit, sort },
  });
  return {
    users: data.data!,
    meta: data.meta!,
  };
}
```

**Sort options to offer:**

- `-createdAt` (newest first, default)
- `createdAt` (oldest first)
- `firstName` (A-Z)
- `-firstName` (Z-A)

### 8.2 User Detail Page

Organize user details into tabs:

**Tab 1: Profile**

Display all user fields in a read-only card. Show an "Edit" button if the user has `users:update` permission.

**Tab 2: Roles**

Show currently assigned roles as a list. Include a "Manage Roles" button that opens the role assignment UI (multi-select + save). Requires `users:assign-roles` permission.

**Tab 3: Effective Policies**

Fetch and display all policies that apply to this user via `GET /users/:id/policies`.

```typescript
async function fetchUserPolicies(userId: string) {
  const { data } = await api.get<ApiResponse<Policy[]>>(
    `/users/${userId}/policies`,
  );
  return data.data!;
}
```

Display policies in a table grouped by effect (deny policies first, then allow). For each policy show: name, effect, actions, whether it is global, and priority.

### 8.3 User Create/Edit Forms

**Create form fields:**

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `firstName` | Text | Yes | 1-50 characters |
| `lastName` | Text | Yes | 1-50 characters |
| `username` | Text | Yes | 3-30 characters, alphanumeric + underscore |
| `email` | Email | Yes | Valid email format |
| `password` | Password | Yes | Min 8 chars, 1+ uppercase, 1+ number |
| `contactNo` | Tel | No | Phone number |
| `roles` | Multi-select | No | Select from available roles |
| `isActive` | Checkbox | No | Defaults to true |

Include a password strength indicator. Validate the pattern (min 8, uppercase, number) on the client side before submission.

**Edit form fields:**

| Field | Type | Notes |
|-------|------|-------|
| `firstName` | Text | Editable |
| `lastName` | Text | Editable |
| `email` | Email | Editable |
| `contactNo` | Tel | Editable |
| `isActive` | Checkbox | Editable |

Username and password cannot be changed via the update endpoint.

Respect field-level restrictions from ABAC policies. Use the `canUser` function to determine which fields the current user can modify, and hide or disable restricted fields.

---

## 9. Error Handling in the UI

### 9.1 Validation Error Display

The API returns structured field-level errors for 400 responses. Map these directly to form fields.

```typescript
import type { AxiosError } from "axios";

function mapApiErrors(
  error: AxiosError<ApiError>,
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  const data = error.response?.data;
  if (data?.errors) {
    for (const err of data.errors) {
      fieldErrors[err.field] = err.message;
    }
  }
  return fieldErrors;
}
```

**Usage with form state:**

```typescript
async function handleSubmit(formData: CreateUserBody) {
  try {
    const { data } = await api.post("/users", formData);
    showToast("User created successfully");
    navigate(`/users/${data.data!.id}`);
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;

      if (status === 400 || status === 409) {
        const fieldErrors = mapApiErrors(error as AxiosError<ApiError>);
        // Set field-level errors in your form library
        Object.entries(fieldErrors).forEach(([field, message]) => {
          form.setError(field, { message });
        });
      } else if (status === 403) {
        showToast(
          "You don't have permission to perform this action",
          "error",
        );
      } else {
        showToast("An unexpected error occurred", "error");
      }
    }
  }
}
```

### 9.2 Permission Denied Handling

When the API returns 403 (Forbidden), the ABAC system has denied the request. Handle this gracefully:

- Show a toast or notification: "You don't have permission to perform this action."
- Do NOT show a blank page or crash the UI.
- Do NOT redirect to the login page (403 is not an authentication issue).
- Optionally redirect to a "no access" page or the previous page.

```typescript
// Global 403 handler in your axios interceptor
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 403) {
      showToast(
        "Access denied. You don't have permission for this action.",
        "error",
      );
    }
    return Promise.reject(error);
  },
);
```

### 9.3 Token Expiration UX

When the automatic token refresh fails (the refresh endpoint itself returns 401), the user's session has truly expired. Handle this with a clear UX:

```typescript
function handleSessionExpired() {
  // Preserve the current URL for post-login redirect
  const returnUrl = window.location.pathname + window.location.search;
  sessionStorage.setItem("returnUrl", returnUrl);

  // Show a modal instead of silently redirecting
  showModal({
    title: "Session Expired",
    message: "Your session has expired. Please log in again.",
    confirmText: "Log In",
    onConfirm: () => {
      clearTokens();
      window.location.href = "/login";
    },
  });
}

// After successful login, redirect back
function onLoginSuccess() {
  const returnUrl = sessionStorage.getItem("returnUrl") || "/dashboard";
  sessionStorage.removeItem("returnUrl");
  navigate(returnUrl);
}
```

This preserves the user's context and avoids frustrating page reloads.

---

## 10. Appendix

### 10.1 All Actions Reference Table

The following table lists every action recognized by the ABAC system, along with the corresponding HTTP method and URL path.

| Action | Description | HTTP Method | URL Path |
|--------|-------------|-------------|----------|
| `users:list` | List all users | GET | /api/v1/users |
| `users:read` | Get single user | GET | /api/v1/users/:id |
| `users:create` | Create user | POST | /api/v1/users |
| `users:update` | Update user | PATCH | /api/v1/users/:id |
| `users:delete` | Delete user | DELETE | /api/v1/users/:id |
| `users:assign-roles` | Assign roles to user | PATCH | /api/v1/users/:id/assign-roles |
| `users:read-policies` | View user's policies | GET | /api/v1/users/:id/policies |
| `roles:list` | List all roles | GET | /api/v1/roles |
| `roles:read` | Get single role | GET | /api/v1/roles/:id |
| `roles:create` | Create role | POST | /api/v1/roles |
| `roles:update` | Update role | PATCH | /api/v1/roles/:id |
| `roles:delete` | Delete role | DELETE | /api/v1/roles/:id |
| `roles:assign-policies` | Assign policies to role | PATCH | /api/v1/roles/:id/assign-policies |
| `policies:list` | List all policies | GET | /api/v1/policies |
| `policies:read` | Get single policy | GET | /api/v1/policies/:id |
| `policies:create` | Create policy | POST | /api/v1/policies |
| `policies:update` | Update policy | PATCH | /api/v1/policies/:id |
| `policies:delete` | Delete policy | DELETE | /api/v1/policies/:id |
| `policies:schema` | Get policy schema | GET | /api/v1/policies/schema |

### 10.2 All Error Codes Reference

| Status | Error Name | Meaning | Frontend Action |
|--------|-----------|---------|----------------|
| 400 | ValidationError | Invalid request data | Show field-level errors inline |
| 400 | CastError | Invalid ObjectId format | Show "Invalid ID" message |
| 401 | UnauthorizedError | Missing/invalid/expired token | Auto-refresh or redirect to login |
| 403 | ForbiddenError | ABAC policy denial | Show "Access denied" notification |
| 404 | NotFoundError | Resource does not exist | Show "Not found" message |
| 409 | ConflictError | Duplicate email/username/slug | Show "Already exists" inline |
| 429 | TooManyRequestsError | Rate limit exceeded | Show "Try again later" with countdown |

### 10.3 Rate Limits Summary

| Category | Limit | Window | Key | Frontend Recommendation |
|----------|-------|--------|-----|------------------------|
| Global | 100 | 15 min | IP | Unlikely to hit in normal use |
| Auth (login/register) | 10 | 15 min | IP + endpoint | Show lockout warning after 7 attempts |
| Refresh | 30 | 15 min | IP | Handle in interceptor |
| Read (GET) | 60 | 1 min | User ID | Debounce search/filter inputs |
| Write (POST/PATCH/DELETE) | 20 | 1 min | User ID | Disable submit button after save |
| Expensive (assign-*) | 5 | 1 min | User ID | Show confirmation dialog before action |

### 10.4 Pagination Query Parameters

All list endpoints accept the same query parameters:

| Parameter | Type | Default | Max | Description |
|-----------|------|---------|-----|-------------|
| `page` | number | 1 | -- | Page number (1-indexed) |
| `limit` | number | 20 | 100 | Items per page |
| `sort` | string | -- | -- | Sort field. Prefix with `-` for descending |

**Example:** `GET /api/v1/users?page=2&limit=10&sort=-createdAt`

### 10.5 ObjectId Validation

All `:id` parameters must be valid MongoDB ObjectIds (24-character hexadecimal strings). The regex pattern is:

```
/^[0-9a-fA-F]{24}$/
```

Validate on the frontend before making API calls to avoid unnecessary 400 errors:

```typescript
function isValidObjectId(id: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(id);
}
```

### 10.6 Wildcard Patterns for Policy Actions

When creating policies, the `actions` array supports three wildcard patterns:

| Pattern | Matches | Example |
|---------|---------|---------|
| `*` | All actions across all resources | Full admin access |
| `{resource}:*` | All actions for a specific resource | `users:*` matches all user actions |
| `*:{action}` | A specific action across all resources | `*:read` matches read on users, roles, policies |

These patterns are evaluated by the backend policy engine. When building a policy creation form, offer these as shortcut options alongside individual action selection.
