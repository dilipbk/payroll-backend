# Frontend Engineer Guide

A comprehensive, step-by-step guide for frontend engineers consuming the payroll backend API. Every example uses TypeScript. This guide covers authentication, API client setup, error handling, permission-aware UI patterns, and management screen construction.

---

## Table of Contents

- [Getting Started](#getting-started)
  - [Base URL and Conventions](#base-url-and-conventions)
  - [Response Envelope](#response-envelope)
  - [Pagination](#pagination)
- [TypeScript Interfaces](#typescript-interfaces)
  - [User](#user)
  - [Role](#role)
  - [Policy](#policy)
  - [PolicyCondition](#policycondition)
  - [Auth Responses](#auth-responses)
- [Authentication Flow](#authentication-flow)
  - [Register](#register)
  - [Login](#login)
  - [Token Refresh](#token-refresh)
  - [Get Current User](#get-current-user)
  - [Logout](#logout)
  - [Account Lockout](#account-lockout)
- [Token Storage Strategy](#token-storage-strategy)
  - [Where to Store Tokens](#where-to-store-tokens)
  - [Bootstrapping on Page Load](#bootstrapping-on-page-load)
  - [When Refresh Fails](#when-refresh-fails)
- [API Client Setup](#api-client-setup)
  - [Creating the Axios Instance](#creating-the-axios-instance)
  - [Request Interceptor](#request-interceptor)
  - [Response Interceptor with Token Refresh Queue](#response-interceptor-with-token-refresh-queue)
  - [Complete API Client](#complete-api-client)
- [Error Handling Patterns](#error-handling-patterns)
  - [Status Code to UI Behavior](#status-code-to-ui-behavior)
  - [Field-Level Error Extraction](#field-level-error-extraction)
  - [Form Integration Example](#form-integration-example)
  - [Rate Limit Headers](#rate-limit-headers)
  - [Global Error Toast](#global-error-toast)
- [Building Permission-Aware UIs](#building-permission-aware-uis)
  - [Understanding ABAC](#understanding-abac)
  - [Fetching User Policies](#fetching-user-policies)
  - [canUser Utility](#canuser-utility)
  - [CanAccess Component (React)](#canaccess-component-react)
  - [usePermissions Hook](#usepermissions-hook)
  - [Protecting Routes](#protecting-routes)
  - [Field-Level Restrictions](#field-level-restrictions)
  - [Action Constants](#action-constants)
- [Building Management UIs](#building-management-uis)
  - [User Management](#user-management)
  - [Role Management](#role-management)
  - [Policy Management](#policy-management)
- [Policy Builder UI](#policy-builder-ui)
  - [Fetching the Schema](#fetching-the-schema)
  - [Schema Response Shape](#schema-response-shape)
  - [Action Grouping](#action-grouping)
  - [Condition Builder](#condition-builder)
  - [Condition Presets](#condition-presets)
  - [Field Restrictions](#field-restrictions)
  - [Complete Form Layout](#complete-form-layout)
  - [Submission](#submission)
- [Module Index](#module-index)
- [Quick Reference](#quick-reference)

---

## Getting Started

### Base URL and Conventions

All API endpoints are prefixed with `/api/v1`. Every request and response body uses `application/json`.

```
Base URL: /api/v1
```

Key conventions:

- All dates are ISO 8601 strings (e.g. `"2026-03-17T10:30:00.000Z"`).
- Field names use camelCase throughout (e.g. `firstName`, `isActive`, `lastLoginDate`).
- IDs are 24-character MongoDB ObjectId strings (e.g. `"507f1f77bcf86cd799439011"`).
- Boolean fields default to `true` for `isActive` and `false` for `isSystem`, `isGlobal`.
- Soft-deleted records are never returned by the API.

### Response Envelope

Every response from the API follows a consistent envelope shape.

**Success response:**

```typescript
interface ApiResponse<T> {
  success: true;
  message: string;
  data: T;
  meta?: PaginationMeta;
}
```

**Error response:**

```typescript
interface ApiError {
  success: false;
  message: string;
  errors?: Array<{ field: string; message: string }>;
}
```

The `errors` array is present only on 400 validation errors. Each entry maps a `field` path (e.g. `"email"`, `"password"`, `"body.firstName"`) to a human-readable `message`.

### Pagination

All list endpoints (`GET /users`, `GET /roles`, `GET /policies`) accept query parameters and return a `meta` object.

**Query parameters:**

| Parameter | Type   | Default | Max | Description              |
|-----------|--------|---------|-----|--------------------------|
| `page`    | number | 1       | --  | Page number (1-indexed)  |
| `limit`   | number | 20      | 100 | Items per page           |
| `sort`    | string | --      | --  | Sort field (optional)    |

**Meta object:**

```typescript
interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
```

**Example request:**

```typescript
const res = await api.get<ApiResponse<User[]>>("/users?page=2&limit=10");
console.log(res.data.meta);
// { total: 47, page: 2, limit: 10, totalPages: 5 }
```

---

## TypeScript Interfaces

Copy these interfaces into your frontend project. They mirror exactly what the API returns after the `toJSON` transform.

### User

```typescript
interface User {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  emailVerifiedAt: string | null;
  profilePhoto: string | null;
  roles: Role[] | string[];  // populated or ObjectId strings
  isActive: boolean;
  contactNo: string | null;
  lastLoginIp: string | null;
  lastLoginDate: string | null;
  deletedAt: string | null;
  fullName: string;           // virtual: "firstName lastName"
  createdAt: string;
  updatedAt: string;
}
```

Fields that are **never** returned by the API:

- `password`
- `refreshToken`
- `failedLoginAttempts`
- `lockedUntil`

When the server applies field-level filtering (ABAC `fields` on a policy), some of the above fields may also be absent. Always use optional chaining or nullish coalescing when rendering.

### Role

```typescript
interface Role {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}
```

System roles (`isSystem: true`) cannot be deleted via the API.

### Policy

```typescript
interface Policy {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  effect: "allow" | "deny";
  actions: string[];
  conditions: PolicyCondition[];
  fields: string[] | null;
  roles: Role[] | string[];   // populated or ObjectId strings
  priority: number;
  isSystem: boolean;
  isGlobal: boolean;
  createdAt: string;
  updatedAt: string;
}
```

System policies (`isSystem: true`) cannot be updated or deleted via the API. The server returns a 403 if you try.

### PolicyCondition

```typescript
interface PolicyCondition {
  attribute: string;
  operator:
    | "$eq"
    | "$ne"
    | "$gt"
    | "$gte"
    | "$lt"
    | "$lte"
    | "$in"
    | "$nin"
    | "$exists"
    | "$regex";
  value: unknown;
}
```

### Auth Responses

```typescript
interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

interface TokenRefreshResponse {
  accessToken: string;
  refreshToken: string;
}
```

---

## Authentication Flow

The backend uses dual JWT tokens: a short-lived access token and a longer-lived refresh token. The refresh token is rotated on every refresh (the old one is invalidated).

### Register

```
POST /api/v1/auth/register
```

```typescript
interface RegisterPayload {
  firstName: string;         // 1-50 chars
  lastName: string;          // 1-50 chars
  username: string;          // 3-30 chars, alphanumeric + underscores only
  email: string;             // valid email
  password: string;          // min 8 chars, at least one uppercase letter, at least one number
  contactNo?: string;        // optional
}

const register = async (payload: RegisterPayload): Promise<AuthResponse> => {
  const res = await api.post<ApiResponse<AuthResponse>>("/auth/register", payload);
  const { accessToken, refreshToken, user } = res.data.data;

  tokenStore.setAccessToken(accessToken);
  tokenStore.setRefreshToken(refreshToken);

  return res.data.data;
};
```

**Registration returns 201** on success. The user is immediately logged in (tokens are returned).

**Common errors:**

| Status | Scenario                          | `errors` field example                            |
|--------|-----------------------------------|--------------------------------------------------|
| 400    | Validation failed                 | `[{ field: "password", message: "Password must be at least 8 characters" }]` |
| 409    | Username or email already exists  | `message: "User already exists"`                  |

### Login

```
POST /api/v1/auth/login
```

```typescript
interface LoginPayload {
  username: string;   // required, non-empty
  password: string;   // required, non-empty
}

const login = async (payload: LoginPayload): Promise<AuthResponse> => {
  const res = await api.post<ApiResponse<AuthResponse>>("/auth/login", payload);
  const { accessToken, refreshToken, user } = res.data.data;

  tokenStore.setAccessToken(accessToken);
  tokenStore.setRefreshToken(refreshToken);

  return res.data.data;
};
```

**Common errors:**

| Status | Scenario                    |
|--------|-----------------------------|
| 401    | Invalid username or password|
| 401    | Account is locked (too many failed attempts) |
| 429    | Auth rate limit exceeded    |

### Token Refresh

```
POST /api/v1/auth/refresh-token
```

```typescript
const refreshTokens = async (): Promise<void> => {
  const currentRefreshToken = tokenStore.getRefreshToken();
  if (!currentRefreshToken) throw new Error("No refresh token available");

  const res = await axios.post<ApiResponse<TokenRefreshResponse>>(
    `${BASE_URL}/auth/refresh-token`,
    { refreshToken: currentRefreshToken }
  );

  tokenStore.setAccessToken(res.data.data.accessToken);
  tokenStore.setRefreshToken(res.data.data.refreshToken);
};
```

Important details:

1. The old refresh token is invalidated after use. You **must** store the new one.
2. If you send an already-used refresh token, the server returns 401 (token reuse detection).
3. Do **not** attach the `Authorization` header to this request. Use a plain axios instance, not the interceptor-wrapped one.

### Get Current User

```
GET /api/v1/auth/me
```

```typescript
const getMe = async (): Promise<User> => {
  const res = await api.get<ApiResponse<{ user: User }>>("/auth/me");
  return res.data.data.user;
};
```

This endpoint requires authentication but does not go through ABAC authorization. It always returns the full user object for the token holder.

### Logout

```
POST /api/v1/auth/logout
```

```typescript
const logout = async (): Promise<void> => {
  try {
    await api.post("/auth/logout");
  } finally {
    tokenStore.clear();
  }
};
```

Logout does two things server-side:

1. Blacklists the current access token (by its `jti` claim) so it cannot be reused.
2. Clears the user's refresh token in the database.

Always clear local tokens even if the API call fails (e.g., if the access token has already expired).

### Account Lockout

The backend tracks failed login attempts. After too many consecutive failures, the account is temporarily locked. The API returns 401 with a message indicating the account is locked. There is no unlock endpoint; it expires automatically.

Display a user-friendly message like: "Your account has been temporarily locked due to too many failed login attempts. Please try again later."

---

## Token Storage Strategy

### Where to Store Tokens

| Token          | Storage Location          | Reason                                          |
|----------------|---------------------------|-------------------------------------------------|
| Access token   | In-memory variable        | Short-lived, avoids XSS exposure                |
| Refresh token  | In-memory variable        | Same; currently sent in request body, not cookie |

**Never store tokens in `localStorage` or `sessionStorage`.** Both are accessible to any JavaScript running on the page, making them vulnerable to XSS attacks.

```typescript
// Simple in-memory token store
let accessToken: string | null = null;
let refreshToken: string | null = null;

export const tokenStore = {
  getAccessToken: () => accessToken,
  setAccessToken: (token: string) => { accessToken = token; },
  getRefreshToken: () => refreshToken,
  setRefreshToken: (token: string) => { refreshToken = token; },
  clear: () => {
    accessToken = null;
    refreshToken = null;
  },
};
```

### Bootstrapping on Page Load

Since in-memory storage is lost on page refresh, you need a strategy to restore the session. Two approaches:

**Approach A: Store refresh token in a secure, httpOnly cookie (requires backend changes).**
On page load, hit `/auth/refresh-token` automatically. If it succeeds, the user is still logged in.

**Approach B: Accept re-login on page refresh.**
Simplest approach for development. The user must log in again after every page refresh.

**Approach C: Store refresh token in sessionStorage (compromise).**
Less secure than in-memory but survives page refreshes within the same tab. Acceptable for internal admin tools.

```typescript
// Approach C example
export const tokenStore = {
  getAccessToken: () => accessToken,
  setAccessToken: (token: string) => { accessToken = token; },
  getRefreshToken: () => sessionStorage.getItem("rt"),
  setRefreshToken: (token: string) => { sessionStorage.setItem("rt", token); },
  clear: () => {
    accessToken = null;
    sessionStorage.removeItem("rt");
  },
};

// On app init
async function initAuth(): Promise<User | null> {
  const rt = tokenStore.getRefreshToken();
  if (!rt) return null;

  try {
    await refreshTokens();
    return await getMe();
  } catch {
    tokenStore.clear();
    return null;
  }
}
```

### When Refresh Fails

If the refresh token is expired or invalid:

1. Clear all stored tokens.
2. Redirect to the login page.
3. Optionally store the current URL so you can redirect back after login.

```typescript
function handleSessionExpired(): void {
  tokenStore.clear();
  const currentPath = window.location.pathname + window.location.search;
  window.location.href = `/login?redirect=${encodeURIComponent(currentPath)}`;
}
```

---

## API Client Setup

### Creating the Axios Instance

```typescript
import axios from "axios";
import type { AxiosError, InternalAxiosRequestConfig } from "axios";

const BASE_URL = "/api/v1";

const api = axios.create({
  baseURL: BASE_URL,
  headers: { "Content-Type": "application/json" },
  timeout: 15000,
});
```

### Request Interceptor

Attach the access token to every outgoing request.

```typescript
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStore.getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});
```

### Response Interceptor with Token Refresh Queue

When a request gets a 401, the interceptor:

1. Pauses all concurrent failing requests.
2. Refreshes the token once.
3. Retries all paused requests with the new token.
4. If refresh fails, redirects to login.

```typescript
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null): void => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error);
    else resolve(token!);
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };

    // Only attempt refresh on 401 and only once per request
    if (error.response?.status !== 401 || originalRequest._retry) {
      return Promise.reject(error);
    }

    // If already refreshing, queue this request
    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({
          resolve: (token: string) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            resolve(api(originalRequest));
          },
          reject,
        });
      });
    }

    originalRequest._retry = true;
    isRefreshing = true;

    try {
      const rt = tokenStore.getRefreshToken();
      if (!rt) throw new Error("No refresh token");

      // Use a plain axios call (not the interceptor-wrapped instance)
      const res = await axios.post<ApiResponse<TokenRefreshResponse>>(
        `${BASE_URL}/auth/refresh-token`,
        { refreshToken: rt }
      );

      const { accessToken: newAccess, refreshToken: newRefresh } = res.data.data;

      tokenStore.setAccessToken(newAccess);
      tokenStore.setRefreshToken(newRefresh);

      originalRequest.headers.Authorization = `Bearer ${newAccess}`;
      processQueue(null, newAccess);

      return api(originalRequest);
    } catch (refreshError) {
      processQueue(refreshError, null);
      tokenStore.clear();
      window.location.href = "/login";
      return Promise.reject(refreshError);
    } finally {
      isRefreshing = false;
    }
  }
);
```

### Complete API Client

Here is the full file you can drop into your project at `src/lib/api.ts`:

```typescript
// src/lib/api.ts
import axios from "axios";
import type { AxiosError, InternalAxiosRequestConfig } from "axios";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ApiResponse<T> {
  success: true;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export interface ApiError {
  success: false;
  message: string;
  errors?: Array<{ field: string; message: string }>;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ---------------------------------------------------------------------------
// Token Store (in-memory)
// ---------------------------------------------------------------------------

let accessToken: string | null = null;
let refreshToken: string | null = null;

export const tokenStore = {
  getAccessToken: () => accessToken,
  setAccessToken: (t: string) => { accessToken = t; },
  getRefreshToken: () => refreshToken,
  setRefreshToken: (t: string) => { refreshToken = t; },
  clear: () => { accessToken = null; refreshToken = null; },
};

// ---------------------------------------------------------------------------
// Axios Instance
// ---------------------------------------------------------------------------

const BASE_URL = "/api/v1";

const api = axios.create({
  baseURL: BASE_URL,
  headers: { "Content-Type": "application/json" },
  timeout: 15000,
});

// ---------------------------------------------------------------------------
// Request Interceptor
// ---------------------------------------------------------------------------

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStore.getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ---------------------------------------------------------------------------
// Response Interceptor (401 retry with token refresh)
// ---------------------------------------------------------------------------

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null): void => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error);
    else resolve(token!);
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    if (error.response?.status !== 401 || original._retry) {
      return Promise.reject(error);
    }

    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({
          resolve: (token: string) => {
            original.headers.Authorization = `Bearer ${token}`;
            resolve(api(original));
          },
          reject,
        });
      });
    }

    original._retry = true;
    isRefreshing = true;

    try {
      const rt = tokenStore.getRefreshToken();
      if (!rt) throw new Error("No refresh token");

      const res = await axios.post(`${BASE_URL}/auth/refresh-token`, {
        refreshToken: rt,
      });

      const { accessToken: a, refreshToken: r } = res.data.data;
      tokenStore.setAccessToken(a);
      tokenStore.setRefreshToken(r);
      original.headers.Authorization = `Bearer ${a}`;
      processQueue(null, a);
      return api(original);
    } catch (err) {
      processQueue(err, null);
      tokenStore.clear();
      window.location.href = "/login";
      return Promise.reject(err);
    } finally {
      isRefreshing = false;
    }
  }
);

export default api;
```

---

## Error Handling Patterns

### Status Code to UI Behavior

| Status | Meaning                  | Recommended UI Action                                                |
|--------|--------------------------|----------------------------------------------------------------------|
| 400    | Validation error         | Show field-specific errors inline on the form                        |
| 401    | Unauthorized             | Interceptor handles refresh; if refresh fails, redirect to login     |
| 403    | Forbidden                | Show "You do not have permission to perform this action"             |
| 404    | Not found                | Show "Resource not found" or redirect to a 404 page                  |
| 409    | Conflict                 | Show "This [username/email/slug] already exists" on the relevant field |
| 429    | Rate limited             | Show "Too many requests. Please try again later." with a countdown   |
| 500    | Internal server error    | Show a generic error toast: "Something went wrong. Please try again."|

### Field-Level Error Extraction

```typescript
interface FieldErrors {
  [field: string]: string;
}

function extractFieldErrors(error: AxiosError<ApiError>): FieldErrors {
  const errors: FieldErrors = {};
  const apiErrors = error.response?.data?.errors;
  if (apiErrors) {
    for (const { field, message } of apiErrors) {
      errors[field] = message;
    }
  }
  return errors;
}
```

### Form Integration Example

```typescript
// React Hook Form or any form library
async function handleCreateUser(formData: CreateUserPayload): Promise<void> {
  try {
    await api.post("/users", formData);
    toast.success("User created successfully");
    navigate("/users");
  } catch (err) {
    if (!axios.isAxiosError(err)) {
      toast.error("An unexpected error occurred");
      return;
    }

    const status = err.response?.status;

    if (status === 400) {
      // Map server validation errors to form fields
      const fieldErrors = extractFieldErrors(err as AxiosError<ApiError>);
      // fieldErrors = { email: "Invalid email address", password: "Password must be at least 8 characters" }
      Object.entries(fieldErrors).forEach(([field, message]) => {
        setError(field, { message });
      });
      return;
    }

    if (status === 409) {
      // Conflict -- duplicate username or email
      toast.error(err.response?.data?.message ?? "A conflict occurred");
      return;
    }

    if (status === 403) {
      toast.error("You do not have permission to create users");
      return;
    }

    toast.error("Failed to create user. Please try again.");
  }
}
```

### Rate Limit Headers

The API returns standard `draft-7` rate limit headers on every response:

| Header                 | Description                                        |
|------------------------|----------------------------------------------------|
| `RateLimit-Limit`      | Maximum number of requests in the current window   |
| `RateLimit-Remaining`  | Number of requests remaining in the current window |
| `RateLimit-Reset`      | Seconds until the rate limit window resets          |

```typescript
function getRateLimitInfo(
  error: AxiosError
): { limit: number; remaining: number; resetInSeconds: number } | null {
  const headers = error.response?.headers;
  if (!headers) return null;

  const limit = Number(headers["ratelimit-limit"]);
  const remaining = Number(headers["ratelimit-remaining"]);
  const reset = Number(headers["ratelimit-reset"]);

  if (isNaN(limit)) return null;

  return { limit, remaining, resetInSeconds: reset };
}

// Usage: show countdown on 429
if (status === 429) {
  const info = getRateLimitInfo(err);
  const seconds = info?.resetInSeconds ?? 60;
  toast.error(`Too many requests. Try again in ${seconds} seconds.`);
}
```

### Global Error Toast

Set up a global response interceptor for errors you do not handle locally:

```typescript
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiError>) => {
    // Let 401 be handled by the refresh interceptor
    if (error.response?.status === 401) return Promise.reject(error);

    // Show toast for unhandled server errors
    if (error.response && error.response.status >= 500) {
      toast.error("A server error occurred. Please try again later.");
    }

    return Promise.reject(error);
  }
);
```

---

## Building Permission-Aware UIs

### Understanding ABAC

The backend uses Attribute-Based Access Control. Here is how it works at a high level:

1. **Actions** are strings in `resource:action` format: `"users:create"`, `"roles:list"`, `"policies:delete"`.
2. **Policies** map actions to an effect (`allow` or `deny`), with optional conditions and field restrictions.
3. **Roles** are assigned to users. Policies reference roles.
4. **Global policies** (`isGlobal: true`) apply to all users regardless of their roles.
5. **Deny overrides allow.** If any deny policy matches, access is denied regardless of allow policies.
6. **Wildcards** are supported: `"*"` matches everything, `"users:*"` matches all user actions, `"*:read"` matches all read actions.

The server **always** performs the authoritative permission check. Client-side checks are for UI convenience only (hiding/showing buttons, disabling menu items).

### Fetching User Policies

To know what the current user can do, fetch their effective policies:

```typescript
// GET /api/v1/users/:userId/policies
// Requires action: users:read-policies

const getUserPolicies = async (userId: string): Promise<Policy[]> => {
  const res = await api.get<ApiResponse<Policy[]>>(`/users/${userId}/policies`);
  return res.data.data;
};
```

Call this once after login and store the result in your auth context or state management.

### canUser Utility

A simplified client-side permission check. This evaluates actions against policy effects but does **not** evaluate conditions (like "self-only"). The server always makes the final decision.

```typescript
function matchesAction(pattern: string, action: string): boolean {
  if (pattern === "*") return true;
  if (pattern === action) return true;

  // Wildcard matching: "users:*" matches "users:create"
  if (pattern.includes("*")) {
    const regex = new RegExp(
      "^" + pattern.replace(/[.*+?^${}()|[\]\\]/g, (m) => (m === "*" ? "[^:]*" : "\\" + m)) + "$"
    );
    return regex.test(action);
  }

  return false;
}

function canUser(policies: Policy[], action: string): boolean {
  // Sort by priority descending (higher priority evaluated first)
  const sorted = [...policies].sort((a, b) => b.priority - a.priority);

  for (const policy of sorted) {
    const actionMatches = policy.actions.some((pattern) => matchesAction(pattern, action));
    if (!actionMatches) continue;

    // Deny overrides: if any deny matches, immediately return false
    if (policy.effect === "deny") return false;
    if (policy.effect === "allow") return true;
  }

  // Implicit deny: if no policy matches, access is denied
  return false;
}
```

### CanAccess Component (React)

A declarative component for conditional rendering based on permissions:

```tsx
import { type ReactNode } from "react";

interface CanAccessProps {
  action: string;
  policies: Policy[];
  children: ReactNode;
  fallback?: ReactNode;
}

function CanAccess({ action, policies, children, fallback = null }: CanAccessProps) {
  if (canUser(policies, action)) {
    return <>{children}</>;
  }
  return <>{fallback}</>;
}

// Usage: conditionally show a "Create User" button
<CanAccess action="users:create" policies={userPolicies}>
  <button onClick={() => navigate("/users/new")}>Create User</button>
</CanAccess>

// Usage: show a disabled button with tooltip as fallback
<CanAccess
  action="users:delete"
  policies={userPolicies}
  fallback={
    <button disabled title="You do not have permission to delete users">
      Delete
    </button>
  }
>
  <button onClick={() => handleDelete(userId)}>Delete</button>
</CanAccess>
```

### usePermissions Hook

A React hook that provides permission checking across your app:

```typescript
import { createContext, useContext, useMemo, type ReactNode } from "react";

interface PermissionsContextValue {
  policies: Policy[];
  can: (action: string) => boolean;
  canAny: (actions: string[]) => boolean;
  canAll: (actions: string[]) => boolean;
}

const PermissionsContext = createContext<PermissionsContextValue>({
  policies: [],
  can: () => false,
  canAny: () => false,
  canAll: () => false,
});

export function PermissionsProvider({
  policies,
  children,
}: {
  policies: Policy[];
  children: ReactNode;
}) {
  const value = useMemo<PermissionsContextValue>(() => ({
    policies,
    can: (action) => canUser(policies, action),
    canAny: (actions) => actions.some((a) => canUser(policies, a)),
    canAll: (actions) => actions.every((a) => canUser(policies, a)),
  }), [policies]);

  return (
    <PermissionsContext.Provider value={value}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissions(): PermissionsContextValue {
  return useContext(PermissionsContext);
}

// Usage in a component:
function UserListPage() {
  const { can } = usePermissions();

  return (
    <div>
      <h1>Users</h1>
      {can("users:create") && <button>Create User</button>}
      {/* table... */}
    </div>
  );
}
```

### Protecting Routes

Use permissions to guard entire routes. If the user lacks permission, redirect them:

```tsx
import { Navigate, Outlet } from "react-router-dom";

interface ProtectedRouteProps {
  action: string;
  redirectTo?: string;
}

function ProtectedRoute({ action, redirectTo = "/403" }: ProtectedRouteProps) {
  const { can } = usePermissions();

  if (!can(action)) {
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}

// In your router config:
<Route element={<ProtectedRoute action="users:list" />}>
  <Route path="/users" element={<UserListPage />} />
</Route>

<Route element={<ProtectedRoute action="policies:list" />}>
  <Route path="/policies" element={<PolicyListPage />} />
</Route>
```

### Field-Level Restrictions

When a policy has a `fields` array (e.g. `["firstName", "lastName", "email"]`), the server only returns those fields. Your UI must handle missing fields gracefully.

```tsx
function UserCard({ user }: { user: Partial<User> }) {
  return (
    <div>
      <h2>{user.fullName ?? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "Unknown"}</h2>
      <p>Email: {user.email ?? "Not available"}</p>
      <p>Username: {user.username ?? "Not available"}</p>
      <p>Phone: {user.contactNo ?? "Not available"}</p>
      {user.isActive !== undefined && (
        <span>{user.isActive ? "Active" : "Inactive"}</span>
      )}
    </div>
  );
}
```

### Action Constants

Mirror the backend action constants in your frontend for type safety:

```typescript
export const ACTIONS = {
  // Users
  USERS_LIST: "users:list",
  USERS_READ: "users:read",
  USERS_CREATE: "users:create",
  USERS_UPDATE: "users:update",
  USERS_DELETE: "users:delete",
  USERS_ASSIGN_ROLES: "users:assign-roles",
  USERS_READ_POLICIES: "users:read-policies",

  // Roles
  ROLES_LIST: "roles:list",
  ROLES_READ: "roles:read",
  ROLES_CREATE: "roles:create",
  ROLES_UPDATE: "roles:update",
  ROLES_DELETE: "roles:delete",
  ROLES_ASSIGN_POLICIES: "roles:assign-policies",

  // Policies
  POLICIES_LIST: "policies:list",
  POLICIES_READ: "policies:read",
  POLICIES_CREATE: "policies:create",
  POLICIES_UPDATE: "policies:update",
  POLICIES_DELETE: "policies:delete",
  POLICIES_SCHEMA: "policies:schema",
} as const;

export type Action = (typeof ACTIONS)[keyof typeof ACTIONS];
```

---

## Building Management UIs

### User Management

#### Endpoints

| Method  | Path                        | Action              | Description           |
|---------|-----------------------------|----------------------|-----------------------|
| GET     | `/users`                    | `users:list`         | List users (paginated)|
| GET     | `/users/:id`                | `users:read`         | Get single user       |
| POST    | `/users`                    | `users:create`       | Create user           |
| PATCH   | `/users/:id`                | `users:update`       | Update user           |
| DELETE  | `/users/:id`                | `users:delete`       | Soft-delete user      |
| PATCH   | `/users/:id/assign-roles`   | `users:assign-roles` | Replace user's roles  |
| GET     | `/users/:id/policies`       | `users:read-policies`| Get effective policies|

#### Create User Form

```typescript
interface CreateUserPayload {
  firstName: string;    // required, 1-50 chars
  lastName: string;     // required, 1-50 chars
  username: string;     // required, 3-30 chars, /^[a-zA-Z0-9_]+$/
  email: string;        // required, valid email
  password: string;     // required, min 8, 1 uppercase, 1 number
  contactNo?: string;   // optional
  roles?: string[];     // optional, array of role ObjectIds
  isActive?: boolean;   // optional, defaults to true
}

const createUser = async (data: CreateUserPayload): Promise<User> => {
  const res = await api.post<ApiResponse<User>>("/users", data);
  return res.data.data;
};
```

#### Update User Form

Note: `username` and `password` are **not** editable via the update endpoint.

```typescript
interface UpdateUserPayload {
  firstName?: string;   // 1-50 chars
  lastName?: string;    // 1-50 chars
  email?: string;       // valid email
  contactNo?: string;
  isActive?: boolean;
}

const updateUser = async (id: string, data: UpdateUserPayload): Promise<User> => {
  const res = await api.patch<ApiResponse<User>>(`/users/${id}`, data);
  return res.data.data;
};
```

#### Assign Roles

This replaces the user's entire role list (not additive).

```typescript
interface AssignRolesPayload {
  roleIds: string[];  // at least one role ID required
}

const assignRoles = async (userId: string, roleIds: string[]): Promise<User> => {
  const res = await api.patch<ApiResponse<User>>(`/users/${userId}/assign-roles`, { roleIds });
  return res.data.data;
};
```

Build a multi-select UI: fetch all roles via `GET /roles`, display them as checkboxes or a transfer list, and submit the selected IDs.

#### User List Table

```tsx
function UserListPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const { can } = usePermissions();

  useEffect(() => {
    api.get<ApiResponse<User[]>>(`/users?page=${page}&limit=20`)
      .then((res) => {
        setUsers(res.data.data);
        setMeta(res.data.meta ?? null);
      });
  }, [page]);

  return (
    <div>
      <h1>Users</h1>
      {can("users:create") && <button>Create User</button>}

      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Username</th>
            <th>Email</th>
            <th>Roles</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td>{user.fullName}</td>
              <td>{user.username}</td>
              <td>{user.email}</td>
              <td>
                {Array.isArray(user.roles) && user.roles.length > 0
                  ? (user.roles as Role[]).map((r) => r.name).join(", ")
                  : "None"}
              </td>
              <td>{user.isActive ? "Active" : "Inactive"}</td>
              <td>
                {can("users:update") && <button>Edit</button>}
                {can("users:delete") && <button>Delete</button>}
                {can("users:assign-roles") && <button>Assign Roles</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {meta && (
        <Pagination
          page={meta.page}
          totalPages={meta.totalPages}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
```

#### Delete User

Deletion is a soft delete. The user record is not removed from the database, but it will no longer appear in list results.

```typescript
const deleteUser = async (id: string): Promise<void> => {
  await api.delete(`/users/${id}`);
};
```

Always confirm with the user before deleting:

```tsx
async function handleDelete(userId: string) {
  const confirmed = window.confirm("Are you sure you want to delete this user?");
  if (!confirmed) return;

  try {
    await deleteUser(userId);
    toast.success("User deleted");
    refreshUserList();
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 403) {
      toast.error("You do not have permission to delete this user");
    } else {
      toast.error("Failed to delete user");
    }
  }
}
```

### Role Management

#### Endpoints

| Method  | Path                           | Action                  | Description            |
|---------|--------------------------------|-------------------------|------------------------|
| GET     | `/roles`                       | `roles:list`            | List roles (paginated) |
| GET     | `/roles/:id`                   | `roles:read`            | Get single role        |
| POST    | `/roles`                       | `roles:create`          | Create role            |
| PATCH   | `/roles/:id`                   | `roles:update`          | Update role            |
| DELETE  | `/roles/:id`                   | `roles:delete`          | Soft-delete role       |
| PATCH   | `/roles/:id/assign-policies`   | `roles:assign-policies` | Replace role's policies|

#### Create Role

```typescript
interface CreateRolePayload {
  name: string;         // required, 1-100 chars
  slug: string;         // required, 1-100 chars, /^[a-z0-9-]+$/
  description?: string; // optional, max 500 chars
}

const createRole = async (data: CreateRolePayload): Promise<Role> => {
  const res = await api.post<ApiResponse<Role>>("/roles", data);
  return res.data.data;
};
```

Tip: auto-generate the slug from the name as the user types:

```typescript
function toSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
```

#### Update Role

The `slug` field is **not** editable after creation.

```typescript
interface UpdateRolePayload {
  name?: string;
  description?: string;
}

const updateRole = async (id: string, data: UpdateRolePayload): Promise<Role> => {
  const res = await api.patch<ApiResponse<Role>>(`/roles/${id}`, data);
  return res.data.data;
};
```

#### Assign Policies to Role

This replaces the role's entire policy list.

```typescript
interface AssignPoliciesPayload {
  policyIds: string[];  // at least one policy ID
}

const assignPolicies = async (roleId: string, policyIds: string[]): Promise<Role> => {
  const res = await api.patch<ApiResponse<Role>>(
    `/roles/${roleId}/assign-policies`,
    { policyIds }
  );
  return res.data.data;
};
```

#### System Roles

Roles with `isSystem: true` (e.g. "Admin") cannot be deleted. In your UI:

```tsx
<button
  disabled={role.isSystem}
  title={role.isSystem ? "System roles cannot be deleted" : "Delete role"}
  onClick={() => handleDeleteRole(role.id)}
>
  Delete
</button>
```

### Policy Management

#### Endpoints

| Method  | Path                 | Action             | Description                   |
|---------|----------------------|--------------------|-------------------------------|
| GET     | `/policies`          | `policies:list`    | List policies (paginated)     |
| GET     | `/policies/schema`   | `policies:schema`  | Get schema for policy builder |
| GET     | `/policies/:id`      | `policies:read`    | Get single policy             |
| POST    | `/policies`          | `policies:create`  | Create policy                 |
| PATCH   | `/policies/:id`      | `policies:update`  | Update policy                 |
| DELETE  | `/policies/:id`      | `policies:delete`  | Soft-delete policy            |

#### Policy List Table

Display policies in a table with visual indicators:

```tsx
function PolicyBadge({ effect }: { effect: "allow" | "deny" }) {
  const color = effect === "allow" ? "green" : "red";
  return <span style={{ color, fontWeight: "bold" }}>{effect.toUpperCase()}</span>;
}

function PolicyListPage() {
  // ... fetch policies ...

  return (
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Effect</th>
          <th>Actions</th>
          <th>Priority</th>
          <th>Scope</th>
          <th>Operations</th>
        </tr>
      </thead>
      <tbody>
        {policies.map((policy) => (
          <tr key={policy.id}>
            <td>{policy.name}</td>
            <td><PolicyBadge effect={policy.effect} /></td>
            <td>{policy.actions.length} action(s)</td>
            <td>{policy.priority}</td>
            <td>{policy.isGlobal ? "Global" : "Role-based"}</td>
            <td>
              {!policy.isSystem && can("policies:update") && <button>Edit</button>}
              {!policy.isSystem && can("policies:delete") && <button>Delete</button>}
              {policy.isSystem && <span title="System policy (read-only)">Locked</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

---

## Policy Builder UI

The policy builder is the most complex form in the application. The `GET /policies/schema` endpoint provides all the metadata you need to build it dynamically.

### Fetching the Schema

```typescript
const getPolicySchema = async (): Promise<PolicySchema> => {
  const res = await api.get<ApiResponse<PolicySchema>>("/policies/schema");
  return res.data.data;
};
```

### Schema Response Shape

```typescript
interface PolicySchemaAttribute {
  path: string;
  type: string;            // "string", "string[]", "boolean"
  description: string;
  category: "subject" | "env" | "resource";
}

interface PolicySchemaOperator {
  key: string;             // "$eq", "$ne", "$gt", etc.
  description: string;     // "Equals", "Not equals", etc.
  valueType: "any" | "number" | "array" | "boolean" | "string";
}

interface PolicySchemaPreset {
  name: string;
  description: string;
  conditions: PolicyCondition[];
}

interface PolicySchema {
  actions: string[];                              // all 19 action strings
  attributes: PolicySchemaAttribute[];            // 8 context attributes
  operators: PolicySchemaOperator[];              // 10 operators
  presets: Record<string, PolicySchemaPreset>;    // 3 condition presets
}
```

The `actions` array returned by the schema endpoint (as of the current codebase) contains exactly these 19 actions:

```
users:list, users:read, users:create, users:update, users:delete, users:assign-roles, users:read-policies
roles:list, roles:read, roles:create, roles:update, roles:delete, roles:assign-policies
policies:list, policies:read, policies:create, policies:update, policies:delete, policies:schema
```

### Action Grouping

Group actions by resource prefix for a cleaner UI:

```typescript
function groupActions(actions: string[]): Record<string, string[]> {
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
//   users: ["users:list", "users:read", "users:create", "users:update", "users:delete", "users:assign-roles", "users:read-policies"],
//   roles: ["roles:list", "roles:read", "roles:create", "roles:update", "roles:delete", "roles:assign-policies"],
//   policies: ["policies:list", "policies:read", "policies:create", "policies:update", "policies:delete", "policies:schema"]
// }
```

Render as grouped checkboxes with a "Select All" toggle per group:

```tsx
function ActionSelector({
  availableActions,
  selectedActions,
  onChange,
}: {
  availableActions: string[];
  selectedActions: string[];
  onChange: (actions: string[]) => void;
}) {
  const groups = groupActions(availableActions);

  const toggleAction = (action: string) => {
    if (selectedActions.includes(action)) {
      onChange(selectedActions.filter((a) => a !== action));
    } else {
      onChange([...selectedActions, action]);
    }
  };

  const toggleGroup = (groupActions: string[]) => {
    const allSelected = groupActions.every((a) => selectedActions.includes(a));
    if (allSelected) {
      onChange(selectedActions.filter((a) => !groupActions.includes(a)));
    } else {
      const merged = new Set([...selectedActions, ...groupActions]);
      onChange(Array.from(merged));
    }
  };

  return (
    <div>
      {Object.entries(groups).map(([resource, actions]) => (
        <fieldset key={resource}>
          <legend>
            <label>
              <input
                type="checkbox"
                checked={actions.every((a) => selectedActions.includes(a))}
                onChange={() => toggleGroup(actions)}
              />
              {resource.charAt(0).toUpperCase() + resource.slice(1)}
            </label>
          </legend>
          {actions.map((action) => (
            <label key={action} style={{ display: "block", marginLeft: 16 }}>
              <input
                type="checkbox"
                checked={selectedActions.includes(action)}
                onChange={() => toggleAction(action)}
              />
              {action}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}
```

### Condition Builder

Build a dynamic form row for each condition:

```tsx
interface ConditionRowProps {
  condition: PolicyCondition;
  attributes: PolicySchemaAttribute[];
  operators: PolicySchemaOperator[];
  onChange: (updated: PolicyCondition) => void;
  onRemove: () => void;
}

function ConditionRow({ condition, attributes, operators, onChange, onRemove }: ConditionRowProps) {
  // Filter operators based on the selected attribute's type
  const selectedAttr = attributes.find((a) => a.path === condition.attribute);
  const filteredOperators = operators.filter((op) => {
    if (op.valueType === "any") return true;
    if (selectedAttr?.type === "boolean" && op.valueType === "boolean") return true;
    if (selectedAttr?.type === "string" && (op.valueType === "string" || op.valueType === "any")) return true;
    if (selectedAttr?.type === "string[]" && op.valueType === "array") return true;
    return op.valueType === "any";
  });

  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      {/* Attribute dropdown, grouped by category */}
      <select
        value={condition.attribute}
        onChange={(e) => onChange({ ...condition, attribute: e.target.value })}
      >
        <option value="">Select attribute...</option>
        {["subject", "env", "resource"].map((category) => (
          <optgroup key={category} label={category.toUpperCase()}>
            {attributes
              .filter((a) => a.category === category)
              .map((a) => (
                <option key={a.path} value={a.path}>
                  {a.path} ({a.description})
                </option>
              ))}
          </optgroup>
        ))}
      </select>

      {/* Operator dropdown */}
      <select
        value={condition.operator}
        onChange={(e) => onChange({ ...condition, operator: e.target.value as PolicyCondition["operator"] })}
      >
        {filteredOperators.map((op) => (
          <option key={op.key} value={op.key}>
            {op.description} ({op.key})
          </option>
        ))}
      </select>

      {/* Value input */}
      <input
        type="text"
        value={String(condition.value ?? "")}
        onChange={(e) => onChange({ ...condition, value: e.target.value })}
        placeholder="Value (use $subject.id for dynamic refs)"
      />

      <button type="button" onClick={onRemove}>Remove</button>
    </div>
  );
}
```

**Dynamic value references:** The value field supports `$subject.id`, `$subject.roles`, and `$subject.isActive` as dynamic references that resolve at evaluation time. For example, `{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }` means "the route parameter :id must equal the requesting user's own ID" (self-access).

### Condition Presets

The schema returns three presets. Display them as quick-add buttons:

```tsx
function PresetButtons({
  presets,
  onApply,
}: {
  presets: Record<string, PolicySchemaPreset>;
  onApply: (presetKey: string) => void;
}) {
  return (
    <div>
      <p>Quick-add condition presets:</p>
      {Object.entries(presets).map(([key, preset]) => (
        <button
          key={key}
          type="button"
          onClick={() => onApply(key)}
          title={preset.description}
        >
          {preset.name}
        </button>
      ))}
    </div>
  );
}
```

The three available presets are:

| Preset Key          | Name              | What It Does                                                        |
|---------------------|-------------------|---------------------------------------------------------------------|
| `self-only`         | Self Only         | `env.params.id $eq $subject.id` -- target resource must be self     |
| `active-users-only` | Active Users Only | `subject.isActive $eq false` -- use with deny effect to block inactive users |
| `own-resource`      | Own Resource      | `resource.ownerId $eq $subject.id` -- resource owner must be self   |

You can send presets in the create/update payload using `conditionPresets`:

```typescript
// Option 1: Send preset keys (server expands them)
await api.post("/policies", {
  name: "Self Profile Read",
  slug: "self-profile-read",
  effect: "allow",
  actions: ["users:read"],
  conditionPresets: ["self-only"],
  isGlobal: true,
});

// Option 2: Send expanded conditions manually
await api.post("/policies", {
  name: "Self Profile Read",
  slug: "self-profile-read",
  effect: "allow",
  actions: ["users:read"],
  conditions: [
    { attribute: "env.params.id", operator: "$eq", value: "$subject.id" },
  ],
  isGlobal: true,
});
```

Both approaches produce the same result. Using `conditionPresets` is simpler; the server merges them with any explicit `conditions` you also provide.

### Field Restrictions

Allow policies can optionally restrict which fields are visible in the response. Add a field tag input:

```tsx
function FieldInput({
  fields,
  onChange,
}: {
  fields: string[] | null;
  onChange: (fields: string[] | null) => void;
}) {
  const [enabled, setEnabled] = useState(fields !== null);
  const [input, setInput] = useState("");

  return (
    <div>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            setEnabled(e.target.checked);
            onChange(e.target.checked ? (fields ?? []) : null);
          }}
        />
        Restrict visible fields
      </label>

      {enabled && (
        <div>
          <p>Fields the user will be able to see:</p>
          <div>
            {(fields ?? []).map((field) => (
              <span key={field} style={{ margin: 4, padding: "2px 8px", background: "#eee" }}>
                {field}
                <button
                  type="button"
                  onClick={() => onChange((fields ?? []).filter((f) => f !== field))}
                >
                  x
                </button>
              </span>
            ))}
          </div>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && input.trim()) {
                e.preventDefault();
                onChange([...(fields ?? []), input.trim()]);
                setInput("");
              }
            }}
            placeholder="Type field name and press Enter"
          />
          <p style={{ fontSize: 12, color: "#666" }}>
            Common fields: firstName, lastName, email, username, contactNo, isActive, roles, fullName
          </p>
        </div>
      )}
    </div>
  );
}
```

### Complete Form Layout

Here is the recommended section order for the policy create/edit form:

1. **Basic Info**
   - Name (text input, required)
   - Slug (text input, required, auto-generated from name, pattern: `^[a-z0-9-]+$`)
   - Description (textarea, optional, max 500 chars)

2. **Effect**
   - Radio buttons: Allow / Deny

3. **Actions**
   - Grouped checkboxes by resource (Users, Roles, Policies)
   - "Select All" per group
   - At least one action required

4. **Conditions**
   - Preset buttons (Self Only, Active Users Only, Own Resource)
   - Dynamic condition rows (attribute + operator + value)
   - "Add Condition" button

5. **Fields** (only shown when effect is "allow")
   - Toggle: "Restrict visible fields"
   - Tag input for field names

6. **Assignment**
   - Roles multi-select (fetch from `GET /roles`)
   - isGlobal toggle (if true, applies to all users regardless of roles)
   - Priority number input (higher = evaluated first, default 0)

7. **Preview**
   - Show the JSON payload that will be submitted

### Submission

```typescript
interface CreatePolicyPayload {
  name: string;
  slug: string;
  description?: string;
  effect: "allow" | "deny";
  actions: string[];                // at least one
  conditions?: PolicyCondition[];   // defaults to []
  conditionPresets?: string[];      // server expands these
  fields?: string[] | null;         // null = no restriction
  roles?: string[];                 // array of role ObjectIds
  priority?: number;                // defaults to 0
  isGlobal?: boolean;               // defaults to false
}

const createPolicy = async (data: CreatePolicyPayload): Promise<Policy> => {
  const res = await api.post<ApiResponse<Policy>>("/policies", data);
  return res.data.data;
};

const updatePolicy = async (id: string, data: Partial<CreatePolicyPayload>): Promise<Policy> => {
  const res = await api.patch<ApiResponse<Policy>>(`/policies/${id}`, data);
  return res.data.data;
};

const deletePolicy = async (id: string): Promise<void> => {
  await api.delete(`/policies/${id}`);
};
```

---

## Module Index

| Module                     | Frontend-Relevant Section                                  |
|----------------------------|------------------------------------------------------------|
| [Authentication](../modules/authentication.md)       | Token flow, login/register, account lockout      |
| [User Management](../modules/user-management.md)     | User CRUD, role assignment, validation rules     |
| [Role Management](../modules/role-management.md)     | Role CRUD, policy assignment                     |
| [Policy Management](../modules/policy-management.md) | Policy CRUD, schema endpoint, condition presets  |
| [ABAC Engine](../modules/abac-engine.md)             | Understanding permissions, policy evaluation     |
| [Rate Limiting](../modules/rate-limiting.md)         | Rate limit tiers, headers, retry strategies      |
| [Infrastructure](../modules/infrastructure.md)       | Error codes, validation rules, response format   |

---

## Quick Reference

### Endpoint Summary

| # | Method | Path                            | Auth | Action                  |
|---|--------|---------------------------------|------|-------------------------|
| 1 | POST   | `/auth/login`                   | No   | --                      |
| 2 | POST   | `/auth/register`                | No   | --                      |
| 3 | POST   | `/auth/refresh-token`           | No   | --                      |
| 4 | POST   | `/auth/logout`                  | Yes  | --                      |
| 5 | GET    | `/auth/me`                      | Yes  | --                      |
| 6 | GET    | `/users`                        | Yes  | `users:list`            |
| 7 | GET    | `/users/:id`                    | Yes  | `users:read`            |
| 8 | POST   | `/users`                        | Yes  | `users:create`          |
| 9 | PATCH  | `/users/:id`                    | Yes  | `users:update`          |
| 10| DELETE | `/users/:id`                    | Yes  | `users:delete`          |
| 11| PATCH  | `/users/:id/assign-roles`       | Yes  | `users:assign-roles`    |
| 12| GET    | `/users/:id/policies`           | Yes  | `users:read-policies`   |
| 13| GET    | `/roles`                        | Yes  | `roles:list`            |
| 14| GET    | `/roles/:id`                    | Yes  | `roles:read`            |
| 15| POST   | `/roles`                        | Yes  | `roles:create`          |
| 16| PATCH  | `/roles/:id`                    | Yes  | `roles:update`          |
| 17| DELETE | `/roles/:id`                    | Yes  | `roles:delete`          |
| 18| PATCH  | `/roles/:id/assign-policies`    | Yes  | `roles:assign-policies` |
| 19| GET    | `/policies`                     | Yes  | `policies:list`         |
| 20| GET    | `/policies/schema`              | Yes  | `policies:schema`       |
| 21| GET    | `/policies/:id`                 | Yes  | `policies:read`         |
| 22| POST   | `/policies`                     | Yes  | `policies:create`       |
| 23| PATCH  | `/policies/:id`                 | Yes  | `policies:update`       |
| 24| DELETE | `/policies/:id`                 | Yes  | `policies:delete`       |

### Status Code Quick Reference

| Code | Meaning            | When It Happens                                     |
|------|--------------------|-----------------------------------------------------|
| 200  | OK                 | Successful GET, PATCH, DELETE, POST (login/refresh)  |
| 201  | Created            | Successful POST (register, create resource)          |
| 400  | Bad Request        | Validation error (check `errors` array)              |
| 401  | Unauthorized       | Missing/expired/invalid token, bad credentials       |
| 403  | Forbidden          | ABAC denied access, or trying to modify system entity|
| 404  | Not Found          | Resource does not exist                              |
| 409  | Conflict           | Duplicate username, email, or slug                   |
| 429  | Too Many Requests  | Rate limit exceeded (check `RateLimit-*` headers)    |
| 500  | Server Error       | Unexpected error (report as a bug)                   |

### Related Documentation

- [API Reference](../references/api-reference.md) -- All 24 endpoints with request/response examples
- [Error Codes](../references/error-codes.md) -- Status codes and error response shapes
- [Environment Variables](../references/environment-variables.md) -- `CORS_ORIGINS` for frontend URL configuration
