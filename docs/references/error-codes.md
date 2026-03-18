# Error Codes Reference

Complete reference for all error codes and error responses returned by the Payroll Backend API.

---

## Table of Contents

- [Response Format](#response-format)
- [Custom Application Errors](#custom-application-errors)
  - [ValidationError (400)](#validationerror-400)
  - [NotFoundError (404)](#notfounderror-404)
  - [UnauthorizedError (401)](#unauthorizederror-401)
  - [ForbiddenError (403)](#forbiddenerror-403)
  - [ConflictError (409)](#conflicterror-409)
  - [TooManyRequestsError (429)](#toomanyrequestserror-429)
- [Mongoose Errors](#mongoose-errors)
  - [CastError (400)](#casterror-400)
  - [Mongoose ValidationError (400)](#mongoose-validationerror-400)
  - [Duplicate Key Error (409)](#duplicate-key-error-409)
- [JWT Errors](#jwt-errors)
  - [JsonWebTokenError (401)](#jsonwebtokenerror-401)
  - [TokenExpiredError (401)](#tokenexpirederror-401)
- [Zod Validation Errors](#zod-validation-errors)
  - [ZodError (400)](#zoderror-400)
  - [ZodValidationError (400)](#zodvalidationerror-400)
- [Unknown / Unexpected Errors](#unknown--unexpected-errors)
- [Cross-References](#cross-references)

---

## Response Format

All API responses follow a consistent envelope structure.

**Success responses:**

```json
{
  "success": true,
  "message": "User retrieved successfully",
  "data": { ... },
  "meta": { "page": 1, "limit": 10, "total": 42, "totalPages": 5 }
}
```

The `meta` field is only present on paginated list endpoints. The `data` field contains the resource or resource array.

**Error responses:**

```json
{
  "success": false,
  "message": "Human-readable error description",
  "errors": [ ... ]
}
```

The `errors` array is only present on validation-related errors (400). It contains objects with `field` and `message` properties describing each specific validation failure.

---

## Custom Application Errors

These errors originate from `src/errors/` and are thrown explicitly in services, controllers, and middleware. All extend the base `AppError` class, which carries a `statusCode` and `isOperational` flag.

### ValidationError (400)

Thrown when business-level validation fails (distinct from schema or Zod validation).

| Property | Value |
|---|---|
| HTTP Status | `400` |
| Default Message | `"Validation failed"` |
| Has `errors` array | Yes |

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "password", "message": "Password must be at least 8 characters" },
    { "field": "email", "message": "Email domain is not allowed" }
  ]
}
```

**Trigger conditions:** Custom business rule violations that do not fit into schema-level validation. Typically thrown in service-layer logic.

---

### NotFoundError (404)

Thrown when a database lookup returns null for an expected resource.

| Property | Value |
|---|---|
| HTTP Status | `404` |
| Default Message | `"{Resource} not found"` |

The constructor accepts a resource name parameter that is interpolated into the message.

```json
{
  "success": false,
  "message": "User not found"
}
```

**Trigger conditions:** Any repository or service call that expects a document by ID or unique field and receives null. Examples include fetching a user by ID, looking up a role by slug, or resolving a policy by ID.

---

### UnauthorizedError (401)

Thrown when authentication fails or is missing.

| Property | Value |
|---|---|
| HTTP Status | `401` |
| Default Message | `"Unauthorized"` |

```json
{
  "success": false,
  "message": "Unauthorized"
}
```

**Trigger conditions:**
- No `Authorization` header present on a protected route.
- Bearer token is missing or malformed.
- Access token signature verification fails.
- Login attempt with invalid credentials (wrong email or password).
- User account is inactive or has been deactivated.
- Refresh token is missing, invalid, or does not match the stored token.

---

### ForbiddenError (403)

Thrown when an authenticated user lacks permission for the requested action.

| Property | Value |
|---|---|
| HTTP Status | `403` |
| Default Message | `"Forbidden"` |

```json
{
  "success": false,
  "message": "Forbidden"
}
```

**Trigger conditions:**
- The ABAC policy engine denies the resolved action for the user's roles.
- A deny-effect policy matches the request and short-circuits evaluation.
- An attempt to modify or delete a system-protected entity (system roles, system policies).
- No matching allow policy exists for the requested action.

---

### ConflictError (409)

Thrown when a creation or update would violate a uniqueness constraint at the application level.

| Property | Value |
|---|---|
| HTTP Status | `409` |
| Default Message | `"Resource already exists"` |

```json
{
  "success": false,
  "message": "User with this email already exists"
}
```

**Trigger conditions:**
- Registering with an email that is already in use.
- Creating a role with a duplicate slug.
- Any service-level uniqueness check that fails before reaching the database.

---

### TooManyRequestsError (429)

Thrown when a client exceeds the configured rate limit.

| Property | Value |
|---|---|
| HTTP Status | `429` |
| Default Message | `"Too many requests, please try again later"` |

```json
{
  "success": false,
  "message": "Too many requests, please try again later"
}
```

**Trigger conditions:**
- General API rate limit (`apiLimiter`) exceeded.
- Auth-specific rate limit (`authLimiter`) exceeded on `/api/v1/auth` routes.

The response may include a `Retry-After` header indicating the number of seconds before the client should retry.

---

## Mongoose Errors

These errors are thrown by Mongoose during database operations and are caught and transformed by the centralized error handler middleware in `src/middlewares/errorHandler.ts`.

### CastError (400)

Returned when a value cannot be cast to the expected type.

| Property | Value |
|---|---|
| HTTP Status | `400` |
| Mongoose Error Name | `CastError` |

```json
{
  "success": false,
  "message": "Invalid value provided"
}
```

**Trigger conditions:** Passing an invalid ObjectId format in URL parameters or query strings. For example, `GET /api/v1/users/not-a-valid-id`.

---

### Mongoose ValidationError (400)

Returned when a document fails Mongoose schema validation on save or update.

| Property | Value |
|---|---|
| HTTP Status | `400` |
| Mongoose Error Name | `ValidationError` |

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "email", "message": "Path `email` is required." },
    { "field": "firstName", "message": "Path `firstName` is required." }
  ]
}
```

**Trigger conditions:** Missing required fields, values that fail schema-level validators (min/max length, regex patterns), or enum mismatches. This is distinct from the custom `ValidationError` class -- the error handler differentiates them by checking the error's constructor origin.

---

### Duplicate Key Error (409)

Returned when a MongoDB unique index constraint is violated.

| Property | Value |
|---|---|
| HTTP Status | `409` |
| MongoDB Error Code | `11000` |

```json
{
  "success": false,
  "message": "Duplicate value for field: email"
}
```

**Trigger conditions:** Inserting or updating a document where a unique-indexed field already has the given value. The field name is extracted from the MongoDB error's `keyPattern` object.

---

## JWT Errors

These errors are thrown by the `jsonwebtoken` library during token verification in the `authenticate` middleware and are transformed by the centralized error handler.

### JsonWebTokenError (401)

Returned when a token is structurally invalid or has been tampered with.

| Property | Value |
|---|---|
| HTTP Status | `401` |
| JWT Error Name | `JsonWebTokenError` |

```json
{
  "success": false,
  "message": "Invalid token"
}
```

**Trigger conditions:** Malformed JWT string, invalid signature, wrong algorithm, or a token signed with a different secret.

---

### TokenExpiredError (401)

Returned when a token's `exp` claim is in the past.

| Property | Value |
|---|---|
| HTTP Status | `401` |
| JWT Error Name | `TokenExpiredError` |

```json
{
  "success": false,
  "message": "Token expired"
}
```

**Trigger conditions:** The access token has passed its expiry time (default 15 minutes). The client should use the `/api/v1/auth/refresh-token` endpoint to obtain a new access token.

---

## Zod Validation Errors

These errors originate from Zod schema parsing, either directly or through the `validate()` middleware factory.

### ZodError (400)

Returned when a direct `schema.parse()` call fails outside of the validate middleware.

| Property | Value |
|---|---|
| HTTP Status | `400` |
| Error Name | `ZodError` |

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "body.email", "message": "Invalid email" },
    { "field": "body.password", "message": "String must contain at least 8 character(s)" }
  ]
}
```

**Trigger conditions:** Any location in the codebase that calls `.parse()` or `.safeParse()` on a Zod schema directly, where the input does not conform to the schema.

---

### ZodValidationError (400)

Returned when the `validate()` middleware rejects incoming request data.

| Property | Value |
|---|---|
| HTTP Status | `400` |
| Error Origin | `validate()` middleware |

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    { "field": "firstName", "message": "Required" },
    { "field": "email", "message": "Invalid email" }
  ]
}
```

**Trigger conditions:** Request body, query parameters, or URL parameters fail validation against the Zod schema defined for the route. The `validate()` middleware parses `req.body`, `req.query`, and `req.params` against the provided schema and collects all issues into the `errors` array.

---

## Unknown / Unexpected Errors

Any error that does not match the categories above is treated as an unexpected internal error.

| Property | Value |
|---|---|
| HTTP Status | `500` (or the error's `statusCode` if present) |

**Production response:**

```json
{
  "success": false,
  "message": "Internal server error"
}
```

**Development response:**

```json
{
  "success": false,
  "message": "Cannot read properties of undefined (reading 'id')",
  "stack": "TypeError: Cannot read properties of undefined (reading 'id')\n    at UserService.getUser (/src/services/userService.ts:42:15)\n    ..."
}
```

In production, error details and stack traces are never exposed to the client. The original error is logged server-side via Winston for debugging. In development (`NODE_ENV !== 'production'`), the actual error message and stack trace are included in the response body to aid debugging.

---

## Cross-References

- **Error handling architecture:** See [Infrastructure Module](../modules/infrastructure.md) for details on the `asyncHandler` wrapper, centralized error handler middleware, and the error class hierarchy.
- **Endpoint-specific errors:** See [API Reference](api-reference.md) for which errors each endpoint can return and under what conditions.
- **ABAC authorization errors:** ForbiddenError (403) responses from the authorize middleware are driven by policy evaluation. See the ABAC section of the infrastructure module for policy engine behavior, deny-overrides algorithm, and wildcard matching rules.
