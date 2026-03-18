# Authentication Module

## Table of Contents

- [Overview](#overview)
- [How It Works](#how-it-works)
- [Architecture](#architecture)
  - [Source Files](#source-files)
  - [Token Structure](#token-structure)
  - [Token Rotation (Atomic CAS)](#token-rotation-atomic-cas)
  - [Token Blacklisting](#token-blacklisting)
  - [Account Lockout](#account-lockout)
  - [Request Flow Diagrams](#request-flow-diagrams)
- [API Endpoints](#api-endpoints)
- [Business Rules](#business-rules)
  - [Validation Rules](#validation-rules)
  - [Security Rules](#security-rules)
- [Configuration](#configuration)
- [Test Scenarios](#test-scenarios)
  - [Positive Cases](#positive-cases)
  - [Negative Cases](#negative-cases)
  - [Edge Cases](#edge-cases)
- [Extension Guide](#extension-guide)
- [Related Modules](#related-modules)

---

## Overview

The authentication module handles the complete user identity lifecycle: login, registration,
token refresh, logout, and current user retrieval. It implements a dual JWT strategy using
short-lived access tokens and long-lived refresh tokens, with token blacklisting via Redis
and automatic account lockout after repeated failed login attempts.

All authentication endpoints are public (no prior token required) except `/logout` and `/me`,
which require a valid access token. Rate limiting is applied to auth routes via `authLimiter`
(login, register) and `refreshLimiter` (refresh-token) to mitigate brute-force attacks.

Key security properties:

- **No username enumeration** -- login returns the same error message whether the username
  does not exist or the password is wrong.
- **Token rotation** -- each refresh invalidates the previous refresh token, limiting the
  window for stolen token reuse.
- **Concurrent refresh detection** -- if two requests attempt to use the same refresh token
  simultaneously, all tokens for that user are revoked.
- **Graceful Redis degradation** -- if Redis is unavailable, the blacklist check passes
  through rather than blocking all authenticated requests.

---

## How It Works

1. **Login**: The user submits a username and password to `POST /api/v1/auth/login`.
2. **Credential validation**: The server looks up the user by username, verifies the account
   is active and not locked, then compares the password hash via `bcrypt`.
3. **Token generation**: On success, the server generates an access token (short-lived,
   default 15 minutes) and a refresh token (long-lived, default 7 days). The refresh token
   is hashed with bcrypt (cost factor 6) and stored on the user document.
4. **Authenticated requests**: The client includes the access token in the `Authorization:
   Bearer <token>` header on subsequent requests.
5. **Token verification**: The `authenticate` middleware extracts the token, verifies its
   signature and type, checks the blacklist, and loads the user. On success it attaches the
   user to `req.user`.
6. **Token refresh**: When the access token expires, the client sends the refresh token to
   `POST /api/v1/auth/refresh-token` to obtain a new token pair. The old refresh token is
   atomically rotated.
7. **Logout**: On `POST /api/v1/auth/logout`, the current access token's JTI is added to
   the Redis blacklist, and the refresh token is cleared from the database.
8. **Audit trail**: Login and logout events are recorded via `auditService.log()` with the
   actor, action, resource, and IP address.

---

## Architecture

### Source Files

| File | Responsibility |
|------|---------------|
| `src/services/authService.ts` | Core auth logic: login, register, refresh, logout, token generation and verification |
| `src/middlewares/authenticate.ts` | Express middleware: verifies Bearer token, checks blacklist, attaches `req.user` |
| `src/controllers/authController.ts` | Route handlers wrapping `authService`, uses `asyncHandler` |
| `src/routes/authRoutes.ts` | Router with 5 endpoints, applies rate limiting and validation middleware |
| `src/validation/authValidation.ts` | Zod schemas for login, register, and refresh-token request bodies |
| `src/services/tokenBlacklistService.ts` | Redis-based JTI blacklist with automatic TTL expiry |
| `src/models/User.ts` | User model with password hashing hooks, lockout fields, refresh token storage |
| `src/config/env.ts` | Environment variable validation including all auth-related settings |

### Token Structure

**Access token** (signed with `JWT_ACCESS_SECRET`):

```json
{
  "userId": "6650a1b2c3d4e5f6a7b8c9d0",
  "type": "access",
  "jti": "550e8400-e29b-41d4-a716-446655440000",
  "iat": 1700000000,
  "exp": 1700000900
}
```

- `jti` (JWT ID): A `crypto.randomUUID()` value used for token blacklisting on logout.
- `type`: Ensures an access token cannot be used as a refresh token and vice versa.
- Default lifetime: 15 minutes (configurable via `JWT_ACCESS_EXPIRES_IN`).

**Refresh token** (signed with `JWT_REFRESH_SECRET`):

```json
{
  "userId": "6650a1b2c3d4e5f6a7b8c9d0",
  "type": "refresh",
  "iat": 1700000000,
  "exp": 1700604800
}
```

- No `jti` -- refresh tokens are validated against the stored hash, not a blacklist.
- Default lifetime: 7 days (configurable via `JWT_REFRESH_EXPIRES_IN`).
- Stored on the user document as a bcrypt hash (cost factor 6) in `user.refreshToken`.

### Token Rotation (Atomic CAS)

Token rotation prevents replay of old refresh tokens. The flow:

1. Client sends the current refresh token to `/refresh-token`.
2. Server verifies the JWT signature and `type: "refresh"`.
3. Server loads the user and their stored refresh token hash.
4. Server compares the submitted token against the stored hash via `bcrypt.compare()`.
5. Server generates a new access + refresh token pair and hashes the new refresh token.
6. Server calls `atomicRefreshTokenRotation(userId, oldHash, newHash)` -- this is a
   compare-and-swap (CAS) operation that only updates the document if `refreshToken`
   still equals `oldHash`.
7. If the CAS succeeds, the new token pair is returned to the client.
8. If the CAS fails (another request already rotated the token), the server revokes ALL
   tokens for that user by setting `refreshToken` to `null`, and returns a 401 error.

This design ensures that if an attacker steals a refresh token and races the legitimate
client, one of them will fail the CAS check and trigger a full revocation, forcing the
user to re-authenticate.

### Token Blacklisting

Token blacklisting handles access token invalidation on logout:

- On logout, the controller extracts the current access token's `jti` and `exp` claims.
- It calls `tokenBlacklistService.add(jti, exp)`, which stores `bl:{jti}` in Redis with
  a TTL equal to the token's remaining lifetime (`exp - now`).
- The `authenticate` middleware calls `tokenBlacklistService.isBlacklisted(jti)` before
  granting access. If the JTI is found in Redis, it throws `"Token has been revoked"`.
- **Graceful degradation**: If Redis is not connected, both `add()` and `isBlacklisted()`
  return silently (add does nothing, isBlacklisted returns `false`). This means logout
  token invalidation is best-effort when Redis is down, but authenticated requests are
  not blocked.

### Account Lockout

Account lockout protects against brute-force password guessing:

- Each failed login increments `user.failedLoginAttempts`.
- When `failedLoginAttempts` reaches `ACCOUNT_LOCKOUT_MAX_ATTEMPTS` (default 5), the
  server sets `user.lockedUntil` to `now + ACCOUNT_LOCKOUT_DURATION_MINUTES` (default 15
  minutes).
- Subsequent login attempts while `lockedUntil > now` return:
  `"Account locked. Try again in X minutes"` (with the actual remaining minutes).
- A successful login resets both `failedLoginAttempts` to 0 and `lockedUntil` to `null`.
- Lockout is checked before password comparison, so locked accounts do not accumulate
  additional failed attempts.

### Request Flow Diagrams

**Login flow:**

```
Client                    Server
  |                         |
  |  POST /auth/login       |
  |  { username, password } |
  |------------------------>|
  |                         |-- authLimiter (rate check)
  |                         |-- validate(loginSchema)
  |                         |-- authService.login()
  |                         |   |-- findByUsername()
  |                         |   |-- check isActive
  |                         |   |-- check lockedUntil
  |                         |   |-- comparePassword()
  |                         |   |-- generate tokens
  |                         |   |-- hash & store refresh token
  |                         |   |-- auditService.log()
  |                         |
  |  { user, accessToken,   |
  |    refreshToken }       |
  |<------------------------|
```

**Authenticated request flow:**

```
Client                    Server
  |                         |
  |  GET /api/v1/users      |
  |  Authorization: Bearer  |
  |------------------------>|
  |                         |-- authenticate middleware
  |                         |   |-- extract token
  |                         |   |-- verifyAccessToken()
  |                         |   |-- isBlacklisted(jti)?
  |                         |   |-- findById(userId)
  |                         |   |-- check isActive
  |                         |   |-- attach req.user
  |                         |-- authorize middleware (ABAC)
  |                         |-- controller handler
  |                         |
  |  { success: true, ... } |
  |<------------------------|
```

---

## API Endpoints

All endpoints are prefixed with `/api/v1/auth`. For full request/response schemas and
examples, see [API Reference](../references/api-reference.md#authentication).

| Method | Path | Auth | Rate Limiter | Description |
|--------|------|------|-------------|-------------|
| `POST` | `/login` | No | `authLimiter` | Authenticate with username + password, receive token pair |
| `POST` | `/register` | No | `authLimiter` | Create new user account, receive token pair |
| `POST` | `/refresh-token` | No | `refreshLimiter` | Exchange refresh token for new token pair |
| `POST` | `/logout` | Yes | None | Blacklist access token JTI, clear refresh token |
| `GET` | `/me` | Yes | None | Return the authenticated user's profile |

**Request bodies:**

- **Login**: `{ username: string, password: string }`
- **Register**: `{ firstName: string, lastName: string, username: string, email: string, password: string, contactNo?: string }`
- **Refresh**: `{ refreshToken: string }`
- **Logout**: No body required (uses the access token from the Authorization header)
- **Me**: No body required

**Response format** (all endpoints):

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": { "id": "...", "firstName": "...", "..." : "..." },
    "accessToken": "eyJhbG...",
    "refreshToken": "eyJhbG..."
  }
}
```

The `/logout` and `/me` endpoints omit `accessToken` and `refreshToken` from the response.
The `/refresh-token` endpoint omits `user`.

---

## Business Rules

### Validation Rules

| Field | Rule |
|-------|------|
| `username` (login) | Non-empty string |
| `password` (login) | Non-empty string |
| `firstName` | 1--50 characters |
| `lastName` | 1--50 characters |
| `username` (register) | 3--30 characters, alphanumeric + underscore only (`/^[a-zA-Z0-9_]+$/`) |
| `email` | Valid email format |
| `password` (register) | Minimum 8 characters, at least one uppercase letter (`/[A-Z]/`), at least one number (`/[0-9]/`) |
| `contactNo` | Optional string |
| `refreshToken` | Non-empty string |

### Security Rules

- **No username enumeration**: Login returns `"Invalid credentials"` for both nonexistent
  usernames and wrong passwords. Inactive accounts also return the same message.
- **Account lockout**: 5 failed attempts triggers a 15-minute lockout (configurable). The
  lockout message includes the remaining minutes but does not reveal whether the account
  exists.
- **Token type enforcement**: Access tokens cannot be used as refresh tokens, and vice
  versa. The `type` claim is checked during verification.
- **Refresh token rotation**: Every successful refresh invalidates the old refresh token.
  Only one refresh token is valid at any time per user.
- **Concurrent refresh protection**: If two refresh requests race, the CAS operation
  ensures only one succeeds. The loser triggers full token revocation for that user.
- **Inactive user blocking**: Users with `isActive: false` cannot authenticate. The
  `authenticate` middleware also rejects inactive users on every request, not just login.
- **Audit logging**: Login and logout events are recorded with actor ID, action name,
  resource type, and client IP address.
- **Rate limiting**: Auth endpoints use `authLimiter` (default 10 requests per 15 minutes).
  The refresh endpoint uses `refreshLimiter` (default 30 requests per 15 minutes).

---

## Configuration

All authentication-related environment variables are validated at startup via Zod in
`src/config/env.ts`. See [Environment Variables](../references/environment-variables.md) for
the complete reference.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `JWT_ACCESS_SECRET` | Yes | -- | Signing secret for access tokens. Minimum 32 characters. |
| `JWT_REFRESH_SECRET` | Yes | -- | Signing secret for refresh tokens. Minimum 32 characters. |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` | Access token lifetime. Accepts any `jsonwebtoken` duration string (e.g., `30m`, `1h`). |
| `JWT_REFRESH_EXPIRES_IN` | No | `7d` | Refresh token lifetime (e.g., `7d`, `30d`). |
| `ACCOUNT_LOCKOUT_MAX_ATTEMPTS` | No | `5` | Number of failed login attempts before lockout. Minimum 1. |
| `ACCOUNT_LOCKOUT_DURATION_MINUTES` | No | `15` | Lockout duration in minutes. Minimum 1. |
| `REDIS_URL` | No | -- | Redis connection URL for token blacklisting and policy cache. If omitted, blacklisting degrades gracefully. |
| `RATE_LIMIT_AUTH_WINDOW_MS` | No | `900000` | Rate limit window for auth endpoints (milliseconds). |
| `RATE_LIMIT_AUTH_MAX` | No | `10` | Maximum requests per window for auth endpoints. |
| `RATE_LIMIT_REFRESH_WINDOW_MS` | No | `900000` | Rate limit window for refresh endpoint (milliseconds). |
| `RATE_LIMIT_REFRESH_MAX` | No | `30` | Maximum requests per window for refresh endpoint. |

---

## Test Scenarios

### Positive Cases

- **Login with valid credentials**: `POST /auth/login` with correct username and password
  returns 200 with `user`, `accessToken`, and `refreshToken`.
- **Register with valid data**: `POST /auth/register` with all required fields returns 201
  with `user`, `accessToken`, and `refreshToken`. The user is created in the database with
  `emailVerifiedAt` set.
- **Refresh with valid token**: `POST /auth/refresh-token` with a valid, non-rotated
  refresh token returns 200 with a new `accessToken` and `refreshToken`.
- **Logout**: `POST /auth/logout` with a valid access token returns 200. Subsequent
  requests using the same access token are rejected with `"Token has been revoked"`.
- **Get current user**: `GET /auth/me` with a valid access token returns 200 with the
  authenticated user's data.
- **Login after lockout expires**: After the lockout duration elapses, the user can log
  in successfully with correct credentials.
- **Login records audit and IP**: After login, the user document has updated
  `lastLoginDate` and `lastLoginIp` fields.

### Negative Cases

- **Wrong password**: `POST /auth/login` with an incorrect password returns 401
  `"Invalid credentials"`.
- **Nonexistent username**: `POST /auth/login` with a username that does not exist returns
  401 `"Invalid credentials"` (same message as wrong password).
- **Inactive account**: `POST /auth/login` for a user with `isActive: false` returns 401
  `"Invalid credentials"`.
- **Lockout trigger**: After 5 consecutive wrong password attempts, the 5th response is
  still 401 `"Invalid credentials"`, but subsequent attempts return 401
  `"Account locked. Try again in X minutes"`.
- **Login while locked**: Any login attempt during the lockout window returns 401
  `"Account locked. Try again in X minutes"`.
- **Duplicate email on register**: `POST /auth/register` with an email that already exists
  returns 409 `"Email already in use"`.
- **Duplicate username on register**: `POST /auth/register` with a username that already
  exists returns 409 `"Username already taken"`.
- **Weak password on register**: `POST /auth/register` with a password that fails
  validation returns 400 with specific validation error messages.
- **Expired refresh token**: `POST /auth/refresh-token` with an expired token returns 401.
- **Already-rotated refresh token**: Using a refresh token that has already been rotated
  returns 401 `"Invalid refresh token"`. If a concurrent rotation is detected via the CAS
  check, it returns 401 `"Refresh token already used -- all tokens revoked"` and clears
  the user's refresh token.
- **Blacklisted access token**: Any request with a blacklisted JTI returns 401
  `"Token has been revoked"`.
- **Expired access token**: Returns 401 `"jwt expired"` (from jsonwebtoken library).
- **Malformed token**: Returns 401 `"jwt malformed"` or `"invalid signature"`.
- **Missing Authorization header**: Returns 401 `"No token provided"`.
- **Wrong token type**: Using a refresh token as an access token (or vice versa) returns
  401 `"Invalid token type"`.
- **Inactive user with valid token**: If a user is deactivated after receiving a token,
  the `authenticate` middleware returns 401 `"User not found or inactive"`.

### Edge Cases

- **Redis unavailable during logout**: The logout endpoint succeeds (refresh token is
  cleared from DB), but the access token JTI is not blacklisted. The access token remains
  valid until it expires naturally.
- **Redis unavailable during authentication**: The blacklist check returns `false` (not
  blacklisted), so previously-logged-out tokens may still work until they expire.
- **Concurrent refresh requests**: Two simultaneous refresh requests with the same token
  will result in one succeeding and one triggering full token revocation.
- **Lockout timer precision**: The remaining minutes are calculated with `Math.ceil()`,
  so "1 minute" may mean anywhere from 1 second to 60 seconds remaining.
- **Login IP tracking**: The `req.ip` is passed to `authService.login()` and stored on
  the user document as `lastLoginIp`. This depends on `TRUST_PROXY` being configured
  correctly for reverse proxy setups.

---

## Extension Guide

### Adding OAuth / Social Login

1. Create new methods in `authService.ts` (e.g., `loginWithGoogle(idToken: string)`) that
   validate the external provider's token and find-or-create the user.
2. Add new routes in `authRoutes.ts` (e.g., `POST /auth/google`).
3. The token generation logic (`generateAccessToken`, `generateRefreshToken`) remains the
   same -- OAuth users receive the same dual-token pair.
4. Add provider-specific fields to the User model if needed (e.g., `googleId`, `provider`).

### Adding Multi-Factor Authentication (MFA)

1. Add MFA fields to the User model: `mfaEnabled: boolean`, `mfaSecret: string`,
   `mfaBackupCodes: string[]`.
2. Modify `authService.login()` to return a partial response (no tokens) when MFA is
   enabled, along with a short-lived MFA challenge token.
3. Add a new endpoint `POST /auth/mfa/verify` that accepts the challenge token + TOTP code,
   and returns the full token pair on success.
4. Add MFA setup endpoints: `POST /auth/mfa/enable` (generates secret + QR code) and
   `POST /auth/mfa/disable`.

### Adding Password Reset

1. Add a `passwordResetToken` and `passwordResetExpires` field to the User model.
2. Create `POST /auth/forgot-password` -- generates a random token, hashes and stores it,
   sends an email with the reset link.
3. Create `POST /auth/reset-password` -- validates the token, updates the password, clears
   the reset fields, and revokes all existing refresh tokens.

### Customizing Token Lifetimes

Adjust `JWT_ACCESS_EXPIRES_IN` and `JWT_REFRESH_EXPIRES_IN` environment variables. Values
follow the `jsonwebtoken` duration format: `15m`, `1h`, `7d`, `30d`, etc. Shorter access
token lifetimes improve security but increase refresh frequency.

---

## Related Modules

- **[ABAC Engine](./abac-engine.md)** -- The `authorize` middleware runs immediately after
  `authenticate` on protected routes. It uses `req.user` (set by authenticate) to evaluate
  attribute-based access control policies.
- **[Infrastructure](./infrastructure.md)** -- Token blacklisting depends on Redis
  (`src/config/redis.ts`). Error handling classes (`src/errors/`) define the `UnauthorizedError`
  and `ConflictError` types thrown by auth service. The `asyncHandler` wrapper in
  `src/lib/asyncHandler.ts` catches promise rejections from auth controllers.
- **[User Management](./user-management.md)** -- The User model (`src/models/User.ts`)
  provides password hashing, the `comparePassword()` method, lockout fields
  (`failedLoginAttempts`, `lockedUntil`), and refresh token storage. The `userRepository`
  provides `findByUsername()`, `findByEmail()`, `findByIdWithRefreshToken()`, and
  `atomicRefreshTokenRotation()` used throughout the auth service.
