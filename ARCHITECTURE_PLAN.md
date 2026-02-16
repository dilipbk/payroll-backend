I have now thoroughly read every file in the codebase and understand the complete picture. Let me produce the comprehensive implementation plan.

---

# Payroll Backend Rewrite -- Comprehensive Implementation Plan

## Preamble: Complete Audit of Current State

After reading every file in the repository, here is the confirmed inventory of bugs and structural issues that the rewrite must address.

### Confirmed Bugs (Runtime-Breaking)

1. **`/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/authorize.js` line 70**: `permissionService.` is a dangling incomplete expression followed by `role.permissions.map(...)` on the same line inside a `flatMap`. This is a syntax error that would crash Node.js on import. The authorize middleware literally cannot function.

2. **`/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/authorize.js` line 81**: References `currentPath` which is never defined in the active code path. The commented-out version used `req.originalUrl` but the active version forgot to define it.

3. **`/Users/techdev/Desktop/payroll/payroll-backend/src/routes/protectedRoutes.js`**: Imports `{ protect, authorize }` from `authController.js`, but `authController` exports neither `protect` nor `authorize`. This file would crash on import. It is never mounted anyway.

4. **`/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/authorize.js`** re-verifies the JWT and re-fetches the user from DB, duplicating what `authenticate.js` already did. The user object is already on `req.user` but authorize ignores it.

5. **`/Users/techdev/Desktop/payroll/payroll-backend/src/repositories/roleRepository.js` line 8-13**: `findRoleById` populates a `groups` field, but the Role model (`/Users/techdev/Desktop/payroll/payroll-backend/src/models/roleModel.js`) has no `groups` field -- it only has `permissions`. This populate silently does nothing.

6. **`/Users/techdev/Desktop/payroll/payroll-backend/src/seeders/roleSeeder.js` line 18**: Pushes a Group ObjectId into `role.permissions` array. The Role model's `permissions` field references Permission, not Group. This seeds corrupted data.

7. **`/Users/techdev/Desktop/payroll/payroll-backend/src/controllers/authController.js` lines 59-124**: `registerUser()` ignores `req.body` entirely and uses hardcoded static data. The access/refresh token methods (`generateAccessToken`, `generateRefreshToken`) reference `ACCESS_TOKEN_SECRET` and `REFRESH_TOKEN_SECRET` env vars that do not exist in any `.env` file. The login method uses `JWT_SECRET` (different key).

8. **`/Users/techdev/Desktop/payroll/payroll-backend/src/app.js` line 33**: `corsOptions` is defined but `cors()` is called without passing it: `app.use(cors())` instead of `app.use(cors(corsOptions))`.

9. **`/Users/techdev/Desktop/payroll/payroll-backend/src/seeders/permissionSeeder.js` line 29**: `permissionService.createPermission(newPermission)` is called without `await`, so errors are silently swallowed and execution continues before the permission is actually saved.

10. **`/Users/techdev/Desktop/payroll/payroll-backend/src/config/permissionConfigs.js`**: Permission routes use `/api/v1/groups/...` but the route index mounts groups at `/api/v1/permission-group`. The permission seeds do not match the actual mounted routes.

### Confirmed Structural Issues

- **No async error wrapper**: Every controller method has its own try/catch returning 500.
- **No input validation**: Only the login route has express-validator rules. Every other route accepts any body.
- **No password protection on query**: User model lacks `select: false` on password, so all queries return password hashes.
- **String booleans**: `is_active` is `String "1"/"0"` instead of `Boolean`.
- **Manual timestamps**: User model has manual `created_at`/`updated_at` while Role uses Mongoose `timestamps: true`. Permission and Group have no timestamps at all.
- **No indexes**: No custom indexes on any model (email, username, slug, etc. rely only on `unique: true` which creates an index but there are no compound indexes or indexes on non-unique queried fields).
- **Hard delete**: `deleteUser` calls `findByIdAndDelete` despite a `deleted_at` field existing on the User model.
- **Default password in repo**: `userRepository.create()` defaults to `"Admin@123"`.
- **Session middleware is a no-op**: Sets a hardcoded `"some_unique_session_id"` cookie.
- **DB-based request logging**: Every HTTP request writes to MongoDB, which will become a performance issue at scale.
- **No pagination**: All list endpoints return every document.
- **Response format inconsistency**: `getUsers` returns raw array, `getUser` returns `{success, data}`, `permissionController` returns raw objects.
- **`.env.dev` committed with real credentials** (MongoDB Atlas URI, JWT secret).
- **`env.local` untracked** but contains the same credentials.
- **nodemon is a production dependency** instead of devDependency.
- **csurf is deprecated** and installed.
- **No ESLint, no Prettier, no tests, no Docker**.

---

## Architecture Decisions for the Rewrite

### Validation Library: Zod (not express-validator)

Rationale: Zod provides TypeScript-like schema validation with superior composability, `.parse()` throws structured errors that integrate cleanly with custom error classes, and the same schemas can validate both request bodies and params. express-validator is more verbose and couples validation logic to route definitions.

### RBAC Model Simplification

The current model has a confusing 4-level hierarchy: User -> Roles -> Groups -> Permissions, but the implementation is broken (Role model has no groups field, seeders push group IDs into permissions array). The rewrite should keep the same conceptual hierarchy but fix the actual data model:

- **Permission**: A route + method pair (unchanged)
- **Group (PermissionGroup)**: A named set of permissions (unchanged)
- **Role**: Has an array of Group references (fixing: add `groups` field to Role model, and also keep direct `permissions` for role-specific overrides)
- **User**: Has an array of Role references (unchanged)

Authorization resolution: User -> Roles -> Groups -> Permissions. Flatten all permissions from all groups of all roles.

### Logging

Replace the MongoDB `Log` model and `logRequest.js` middleware with Winston (file/stdout) + Morgan (HTTP requests piped through Winston). This is the standard production approach.

---

## Phased Implementation Plan

---

### PHASE 0: Project Scaffolding and Tooling

**Goal**: Set up the development environment, linting, formatting, Docker, and the new directory structure. Nothing runs yet, but the skeleton is ready.

**Dependencies**: None. This is the foundation.

#### Step 0.1: Clean up git and environment files

- Delete `env.local` (untracked, contains secrets)
- Delete `.env.dev` from tracking (it is currently staged with `M .env.dev`)
- Update `/Users/techdev/Desktop/payroll/payroll-backend/.gitignore` to add:
  ```
  .env*
  !.env.example
  ```
- Create `/Users/techdev/Desktop/payroll/payroll-backend/.env.example`:
  ```
  NODE_ENV=development
  PORT=8080
  MONGODB_URI=mongodb://localhost:27017/payroll_db
  DB_NAME=payroll_db
  JWT_ACCESS_SECRET=change-me-access-secret
  JWT_REFRESH_SECRET=change-me-refresh-secret
  JWT_ACCESS_EXPIRES_IN=15m
  JWT_REFRESH_EXPIRES_IN=7d
  CORS_ORIGINS=http://localhost:5173,http://localhost:3000
  LOG_LEVEL=debug
  ```

#### Step 0.2: Overhaul `package.json`

New `/Users/techdev/Desktop/payroll/payroll-backend/package.json`:
```json
{
  "name": "payroll-backend",
  "version": "2.0.0",
  "type": "module",
  "engines": { "node": ">=20.0.0" },
  "scripts": {
    "dev": "nodemon ./src/server.js",
    "start": "node ./src/server.js",
    "seed": "node ./src/seeders/index.js",
    "lint": "eslint src/",
    "lint:fix": "eslint src/ --fix",
    "format": "prettier --write \"src/**/*.js\"",
    "test": "node --experimental-vm-modules node_modules/.bin/jest"
  },
  "dependencies": {
    "bcryptjs": "^2.4.3",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "express": "^4.21.1",
    "express-rate-limit": "^7.4.1",
    "helmet": "^8.0.0",
    "jsonwebtoken": "^9.0.2",
    "mongoose": "^8.7.2",
    "morgan": "^1.10.0",
    "path-to-regexp": "^8.2.0",
    "winston": "^3.11.0",
    "zod": "^3.22.0"
  },
  "devDependencies": {
    "cross-env": "^7.0.3",
    "eslint": "^9.0.0",
    "eslint-config-prettier": "^9.1.0",
    "eslint-plugin-import": "^2.29.0",
    "jest": "^29.7.0",
    "nodemon": "^3.1.7",
    "prettier": "^3.2.0",
    "supertest": "^6.3.3"
  }
}
```

Key changes: Remove `csurf`, remove `express-validator`, add `zod`, `winston`, linting/testing tools. Move `nodemon` to devDependencies. Add `seed` script.

#### Step 0.3: Create ESLint and Prettier configs

Create `/Users/techdev/Desktop/payroll/payroll-backend/eslint.config.js` (flat config for ESLint 9):
```js
import js from "@eslint/js";
import prettier from "eslint-config-prettier";

export default [
  js.configs.recommended,
  prettier,
  {
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: {
        process: "readonly",
        console: "readonly",
      },
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_|^next$" }],
      "no-console": ["warn", { allow: ["error"] }],
      "prefer-const": "error",
    },
  },
];
```

Create `/Users/techdev/Desktop/payroll/payroll-backend/.prettierrc`:
```json
{
  "semi": true,
  "singleQuote": false,
  "trailingComma": "all",
  "printWidth": 100,
  "tabWidth": 2
}
```

Create `/Users/techdev/Desktop/payroll/payroll-backend/nodemon.json`:
```json
{
  "watch": ["src"],
  "ext": "js,json",
  "ignore": ["src/**/*.test.js"],
  "exec": "node ./src/server.js"
}
```

#### Step 0.4: Docker setup

Create `/Users/techdev/Desktop/payroll/payroll-backend/Dockerfile`:
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY . .
EXPOSE 8080
CMD ["node", "src/server.js"]
```

Create `/Users/techdev/Desktop/payroll/payroll-backend/docker-compose.yml`:
```yaml
version: "3.8"
services:
  app:
    build: .
    ports:
      - "${PORT:-8080}:8080"
    env_file: .env
    depends_on:
      - mongo
    volumes:
      - ./src:/app/src
    command: pnpm dev

  mongo:
    image: mongo:7
    ports:
      - "27017:27017"
    volumes:
      - mongo_data:/data/db

volumes:
  mongo_data:
```

Create `/Users/techdev/Desktop/payroll/payroll-backend/.dockerignore`:
```
node_modules
.git
.env*
!.env.example
logs/
```

#### Step 0.5: Create new directory structure

The new file tree (create empty directories as needed):

```
src/
  config/
    env.js           (env validation + export)
    database.js      (mongoose connection)
    cors.js          (CORS options)
    rateLimiter.js   (rate limiting config)
    permissions.js   (permission seed definitions)
  errors/
    AppError.js
    index.js         (re-exports all error classes)
  lib/
    logger.js        (Winston setup)
    asyncHandler.js  (async wrapper)
    response.js      (response helper)
  middlewares/
    authenticate.js
    authorize.js
    notFound.js
    errorHandler.js  (centralized error handler, moved from utils)
  models/
    User.js
    Role.js
    Permission.js
    Group.js
  repositories/
    userRepository.js
    roleRepository.js
    permissionRepository.js
    groupRepository.js
    BaseRepository.js  (shared CRUD logic)
  services/
    authService.js
    userService.js
    roleService.js
    permissionService.js
    groupService.js
  controllers/
    authController.js
    userController.js
    roleController.js
    permissionController.js
    groupController.js
  routes/
    index.js
    authRoutes.js
    userRoutes.js
    roleRoutes.js
    permissionRoutes.js
    groupRoutes.js
  validation/
    authValidation.js
    userValidation.js
    roleValidation.js
    permissionValidation.js
    groupValidation.js
    common.js         (shared schemas: objectId, pagination)
  seeders/
    index.js          (orchestrator, run via `pnpm seed`)
    permissionSeeder.js
    groupSeeder.js
    roleSeeder.js
    userSeeder.js
  app.js
  server.js
```

**Verification**: After Phase 0, you can run `pnpm install`, `pnpm lint` (should pass on empty/skeleton files), and `docker-compose up mongo` to verify MongoDB is accessible.

---

### PHASE 1: Core Infrastructure (No Business Logic)

**Goal**: Build the foundational utilities that everything else depends on: config validation, logger, error system, response helper, async handler, and centralized error middleware. Once this phase is done, you have a runnable Express app with proper error handling but no routes yet.

**Dependencies**: Phase 0 complete.

#### Step 1.1: Environment config -- `/Users/techdev/Desktop/payroll/payroll-backend/src/config/env.js`

```js
import dotenv from "dotenv";
import { z } from "zod";

// Load .env file based on NODE_ENV (defaults to .env)
const envFile = process.env.NODE_ENV === "production" ? ".env" : ".env";
dotenv.config({ path: envFile });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(8080),
  MONGODB_URI: z.string().url(),
  DB_NAME: z.string().default("payroll_db"),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  CORS_ORIGINS: z.string().default("http://localhost:5173"),
  LOG_LEVEL: z.enum(["error", "warn", "info", "debug"]).default("info"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = Object.freeze(parsed.data);
export default env;
```

Key design: Validates on import. If any required var is missing, the process exits immediately with a clear message. Every other module imports `env` instead of reading `process.env` directly.

#### Step 1.2: Logger -- `/Users/techdev/Desktop/payroll/payroll-backend/src/lib/logger.js`

```js
import winston from "winston";
import env from "../config/env.js";

const logger = winston.createLogger({
  level: env.LOG_LEVEL,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    env.NODE_ENV === "production"
      ? winston.format.json()
      : winston.format.combine(winston.format.colorize(), winston.format.simple()),
  ),
  transports: [
    new winston.transports.Console(),
    ...(env.NODE_ENV === "production"
      ? [
          new winston.transports.File({ filename: "logs/error.log", level: "error" }),
          new winston.transports.File({ filename: "logs/combined.log" }),
        ]
      : []),
  ],
});

export default logger;
```

#### Step 1.3: Error classes -- `/Users/techdev/Desktop/payroll/payroll-backend/src/errors/AppError.js`

```js
export class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message = "Validation failed", errors = []) {
    super(message, 400);
    this.errors = errors;
  }
}

export class NotFoundError extends AppError {
  constructor(resource = "Resource") {
    super(`${resource} not found`, 404);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized") {
    super(message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Forbidden") {
    super(message, 403);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource already exists") {
    super(message, 409);
  }
}
```

`/Users/techdev/Desktop/payroll/payroll-backend/src/errors/index.js` re-exports all from `AppError.js`.

#### Step 1.4: Async handler -- `/Users/techdev/Desktop/payroll/payroll-backend/src/lib/asyncHandler.js`

```js
/**
 * Wraps an async route handler to catch errors and pass them to next().
 * Eliminates try/catch blocks in every controller method.
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export default asyncHandler;
```

#### Step 1.5: Response helper -- `/Users/techdev/Desktop/payroll/payroll-backend/src/lib/response.js`

```js
/**
 * Standardized API response format.
 * Every response from the API will use this structure.
 */
export const sendSuccess = (res, { data = null, message = "Success", statusCode = 200, meta = null }) => {
  const response = { success: true, message, data };
  if (meta) response.meta = meta;  // for pagination
  return res.status(statusCode).json(response);
};

export const sendCreated = (res, { data = null, message = "Created successfully" }) => {
  return sendSuccess(res, { data, message, statusCode: 201 });
};

export const sendNoContent = (res) => {
  return res.status(204).end();
};
```

Every response from every endpoint will be `{ success: true, message: "...", data: {...}, meta?: {...} }` or `{ success: false, message: "...", errors?: [...] }` (from error handler).

#### Step 1.6: Centralized error handler -- `/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/errorHandler.js`

```js
import { AppError, ValidationError } from "../errors/index.js";
import logger from "../lib/logger.js";
import env from "../config/env.js";

const errorHandler = (err, req, res, _next) => {
  // Log the error
  if (err.isOperational) {
    logger.warn(err.message);
  } else {
    logger.error("Unexpected error:", err);
  }

  // Mongoose validation error
  if (err.name === "ValidationError" && err.errors && !err.isOperational) {
    const errors = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    return res.status(400).json({ success: false, message: "Validation failed", errors });
  }

  // Mongoose duplicate key error
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern)[0];
    return res.status(409).json({
      success: false,
      message: `Duplicate value for field: ${field}`,
    });
  }

  // Mongoose CastError (invalid ObjectId)
  if (err.name === "CastError") {
    return res.status(400).json({
      success: false,
      message: `Invalid ${err.path}: ${err.value}`,
    });
  }

  // JWT errors
  if (err.name === "JsonWebTokenError") {
    return res.status(401).json({ success: false, message: "Invalid token" });
  }
  if (err.name === "TokenExpiredError") {
    return res.status(401).json({ success: false, message: "Token expired" });
  }

  // Zod validation error (from validation middleware)
  if (err.name === "ZodError") {
    const errors = err.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    return res.status(400).json({ success: false, message: "Validation failed", errors });
  }

  // Custom AppError subclasses
  if (err instanceof ValidationError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errors: err.errors,
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
  }

  // Unknown errors -- hide details in production
  const statusCode = err.statusCode || 500;
  return res.status(statusCode).json({
    success: false,
    message: env.NODE_ENV === "production" ? "Internal server error" : err.message,
    ...(env.NODE_ENV !== "production" && { stack: err.stack }),
  });
};

export default errorHandler;
```

#### Step 1.7: Database connection -- `/Users/techdev/Desktop/payroll/payroll-backend/src/config/database.js`

```js
import mongoose from "mongoose";
import env from "./env.js";
import logger from "../lib/logger.js";

const connectDB = async () => {
  try {
    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.DB_NAME,
    });
    logger.info(`MongoDB connected to ${env.DB_NAME}`);
  } catch (error) {
    logger.error("Database connection failed:", error);
    process.exit(1);
  }
};

export default connectDB;
```

Note: Removed deprecated `useUnifiedTopology` option (not needed in Mongoose 8).

#### Step 1.8: CORS config -- `/Users/techdev/Desktop/payroll/payroll-backend/src/config/cors.js`

```js
import env from "./env.js";

const allowedOrigins = env.CORS_ORIGINS.split(",").map((o) => o.trim());

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true,
  optionsSuccessStatus: 200,
};

export default corsOptions;
```

#### Step 1.9: Rate limiter -- `/Users/techdev/Desktop/payroll/payroll-backend/src/config/rateLimiter.js`

```js
import rateLimit from "express-rate-limit";

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many requests, please try again later" },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many auth attempts, please try again later" },
});
```

#### Step 1.10: Not Found handler -- `/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/notFound.js`

```js
const notFoundHandler = (req, res, _next) => {
  res.status(404).json({ success: false, message: `Route ${req.method} ${req.originalUrl} not found` });
};

export default notFoundHandler;
```

#### Step 1.11: Minimal `app.js` and `server.js`

`/Users/techdev/Desktop/payroll/payroll-backend/src/app.js`:
```js
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import corsOptions from "./config/cors.js";
import { apiLimiter } from "./config/rateLimiter.js";
import logger from "./lib/logger.js";
import notFoundHandler from "./middlewares/notFound.js";
import errorHandler from "./middlewares/errorHandler.js";
import routes from "./routes/index.js";

const app = express();

// Security
app.use(helmet());
app.use(cors(corsOptions));
app.use(apiLimiter);

// Body parsing
app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: false }));

// HTTP request logging via Morgan -> Winston
const morganStream = { write: (message) => logger.info(message.trim()) };
app.use(morgan("combined", { stream: morganStream }));

// API routes
app.use("/api/v1", routes);

// Error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
```

`/Users/techdev/Desktop/payroll/payroll-backend/src/server.js`:
```js
import env from "./config/env.js";   // must be first -- validates env vars
import app from "./app.js";
import connectDB from "./config/database.js";
import logger from "./lib/logger.js";

const start = async () => {
  await connectDB();
  app.listen(env.PORT, () => {
    logger.info(`Server running on http://localhost:${env.PORT} [${env.NODE_ENV}]`);
  });
};

start().catch((err) => {
  logger.error("Failed to start server:", err);
  process.exit(1);
});
```

**Verification**: After Phase 1, the app should start (`pnpm dev`), connect to MongoDB, return 404 JSON for any route, and handle errors properly. No business routes exist yet.

---

### PHASE 2: Models and Base Repository

**Goal**: Build all Mongoose models with correct schemas, indexes, hooks, and virtual fields. Build a BaseRepository class with shared CRUD logic that all entity repositories extend.

**Dependencies**: Phase 1 complete (env config, logger available).

#### Step 2.1: User Model -- `/Users/techdev/Desktop/payroll/payroll-backend/src/models/User.js`

```js
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    emailVerifiedAt: { type: Date, default: null },
    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,     // <-- never returned by default
    },
    profilePhoto: { type: String, default: null },
    roles: [{ type: mongoose.Schema.Types.ObjectId, ref: "Role" }],
    isActive: { type: Boolean, default: true },      // <-- proper Boolean
    contactNo: { type: String, trim: true, default: null },
    lastLoginIp: { type: String, default: null },
    lastLoginDate: { type: Date, default: null },
    refreshToken: { type: String, select: false, default: null },
    deletedAt: { type: Date, default: null },         // soft delete
  },
  {
    timestamps: true,    // auto createdAt, updatedAt
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        delete ret.password;
        delete ret.refreshToken;
        return ret;
      },
    },
  },
);

// Virtual: fullName
userSchema.virtual("fullName").get(function () {
  return `${this.firstName} ${this.lastName}`.trim();
});

// Index for soft-delete aware queries
userSchema.index({ deletedAt: 1 });
userSchema.index({ email: 1 });
userSchema.index({ username: 1 });

// Pre-save: hash password if modified
userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Instance method: compare password
userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

// Query middleware: exclude soft-deleted by default
userSchema.pre(/^find/, function (next) {
  if (this.getOptions().includeSoftDeleted) return next();
  this.where({ deletedAt: null });
  next();
});

const User = mongoose.model("User", userSchema);
export default User;
```

Key fixes: `select: false` on password and refreshToken; proper Boolean for `isActive`; Mongoose `timestamps: true`; `toJSON` transform strips sensitive fields; password hashing in pre-save hook (not in repository); soft delete query middleware; camelCase field names.

#### Step 2.2: Permission Model -- `/Users/techdev/Desktop/payroll/payroll-backend/src/models/Permission.js`

```js
import mongoose from "mongoose";

const permissionSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    route: { type: String, required: true },
    method: {
      type: String,
      required: true,
      uppercase: true,
      enum: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    },
    description: { type: String, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Compound index: route + method should be unique
permissionSchema.index({ route: 1, method: 1 }, { unique: true });

const Permission = mongoose.model("Permission", permissionSchema);
export default Permission;
```

#### Step 2.3: Group Model -- `/Users/techdev/Desktop/payroll/payroll-backend/src/models/Group.js`

```js
import mongoose from "mongoose";

const groupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    description: { type: String, default: null },
    permissions: [{ type: mongoose.Schema.Types.ObjectId, ref: "Permission" }],
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

const Group = mongoose.model("Group", groupSchema);
export default Group;
```

#### Step 2.4: Role Model -- `/Users/techdev/Desktop/payroll/payroll-backend/src/models/Role.js`

```js
import mongoose from "mongoose";

const roleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    description: { type: String, default: null },
    groups: [{ type: mongoose.Schema.Types.ObjectId, ref: "Group" }],     // <-- fixed
    permissions: [{ type: mongoose.Schema.Types.ObjectId, ref: "Permission" }], // direct overrides
    isSystem: { type: Boolean, default: false }, // prevent deletion of system roles
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

const Role = mongoose.model("Role", roleSchema);
export default Role;
```

Key fix: The Role model now has both `groups` (array of Group refs) and `permissions` (array of direct Permission refs). This fixes the fundamental data model confusion in the current codebase.

#### Step 2.5: BaseRepository -- `/Users/techdev/Desktop/payroll/payroll-backend/src/repositories/BaseRepository.js`

```js
import { NotFoundError } from "../errors/index.js";

class BaseRepository {
  constructor(model) {
    this.model = model;
  }

  async findAll({ filter = {}, sort = { createdAt: -1 }, page = 1, limit = 20, populate = [] } = {}) {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.model.find(filter).sort(sort).skip(skip).limit(limit).populate(populate),
      this.model.countDocuments(filter),
    ]);
    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(id, { populate = [] } = {}) {
    return this.model.findById(id).populate(populate);
  }

  async findOne(filter, { populate = [] } = {}) {
    return this.model.findOne(filter).populate(populate);
  }

  async create(data) {
    const doc = new this.model(data);
    return doc.save();
  }

  async updateById(id, data) {
    return this.model.findByIdAndUpdate(id, data, { new: true, runValidators: true });
  }

  async deleteById(id) {
    return this.model.findByIdAndDelete(id);
  }

  // Soft delete
  async softDeleteById(id) {
    return this.model.findByIdAndUpdate(id, { deletedAt: new Date() }, { new: true });
  }

  async restore(id) {
    return this.model.findByIdAndUpdate(
      id,
      { deletedAt: null },
      { new: true },
    ).setOptions({ includeSoftDeleted: true });
  }
}

export default BaseRepository;
```

Key feature: Built-in **pagination** (returns `{ data, meta }` where `meta` has `total`, `page`, `limit`, `totalPages`). Built-in **soft delete** and **restore**.

#### Step 2.6: Entity repositories

Each extends BaseRepository and adds entity-specific queries.

`/Users/techdev/Desktop/payroll/payroll-backend/src/repositories/userRepository.js`:
```js
import BaseRepository from "./BaseRepository.js";
import User from "../models/User.js";

class UserRepository extends BaseRepository {
  constructor() {
    super(User);
  }

  async findByUsername(username) {
    return User.findOne({ username }).select("+password +refreshToken");
  }

  async findByEmail(email) {
    return User.findOne({ email });
  }

  async findByIdWithPassword(id) {
    return User.findById(id).select("+password");
  }

  async findByRefreshToken(token) {
    return User.findOne({ refreshToken: token }).select("+refreshToken");
  }

  async updateRefreshToken(userId, token) {
    return User.findByIdAndUpdate(userId, { refreshToken: token });
  }

  async assignRoles(userId, roleIds) {
    return User.findByIdAndUpdate(userId, { roles: roleIds }, { new: true }).populate("roles");
  }
}

export default new UserRepository();
```

`/Users/techdev/Desktop/payroll/payroll-backend/src/repositories/roleRepository.js`:
```js
import BaseRepository from "./BaseRepository.js";
import Role from "../models/Role.js";

class RoleRepository extends BaseRepository {
  constructor() {
    super(Role);
  }

  async findBySlug(slug) {
    return Role.findOne({ slug });
  }

  async findByIdWithGroupsAndPermissions(id) {
    return Role.findById(id)
      .populate({ path: "groups", populate: { path: "permissions" } })
      .populate("permissions");
  }

  async assignGroups(roleId, groupIds) {
    return Role.findByIdAndUpdate(roleId, { groups: groupIds }, { new: true }).populate("groups");
  }

  async assignPermissions(roleId, permissionIds) {
    return Role.findByIdAndUpdate(
      roleId,
      { permissions: permissionIds },
      { new: true },
    ).populate("permissions");
  }
}

export default new RoleRepository();
```

`/Users/techdev/Desktop/payroll/payroll-backend/src/repositories/permissionRepository.js`:
```js
import BaseRepository from "./BaseRepository.js";
import Permission from "../models/Permission.js";

class PermissionRepository extends BaseRepository {
  constructor() {
    super(Permission);
  }

  async findBySlug(slug) {
    return Permission.findOne({ slug });
  }

  async findByRouteAndMethod(route, method) {
    return Permission.findOne({ route, method: method.toUpperCase() });
  }
}

export default new PermissionRepository();
```

`/Users/techdev/Desktop/payroll/payroll-backend/src/repositories/groupRepository.js`:
```js
import BaseRepository from "./BaseRepository.js";
import Group from "../models/Group.js";

class GroupRepository extends BaseRepository {
  constructor() {
    super(Group);
  }

  async findBySlug(slug) {
    return Group.findOne({ slug });
  }

  async findAllWithPermissions(filter = {}) {
    return Group.find(filter).populate("permissions");
  }

  async assignPermissions(groupId, permissionIds) {
    return Group.findByIdAndUpdate(
      groupId,
      { permissions: permissionIds },
      { new: true },
    ).populate("permissions");
  }
}

export default new GroupRepository();
```

**Verification**: After Phase 2, you can write a quick smoke test that imports each model and repository and validates they instantiate without errors. You can also use the Mongoose connection from Phase 1 to test creating/reading documents.

---

### PHASE 3: Validation Schemas

**Goal**: Create Zod schemas for every request body, params, and query. Build a reusable validation middleware that wraps Zod schemas.

**Dependencies**: Phase 1 (error classes).

#### Step 3.1: Common validation schemas -- `/Users/techdev/Desktop/payroll/payroll-backend/src/validation/common.js`

```js
import { z } from "zod";
import mongoose from "mongoose";

// Reusable ObjectId validator
export const objectId = z.string().refine(
  (val) => mongoose.Types.ObjectId.isValid(val),
  { message: "Invalid ObjectId" },
);

// Reusable pagination query schema
export const paginationQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  sort: z.string().optional(),
});

// Params schema for routes with :id
export const idParam = z.object({
  id: objectId,
});

// Generic validation middleware factory
export const validate = (schema) => (req, _res, next) => {
  const { body, params, query } = schema;
  const errors = [];

  if (body) {
    const result = body.safeParse(req.body);
    if (!result.success) errors.push(...result.error.issues);
    else req.body = result.data;
  }

  if (params) {
    const result = params.safeParse(req.params);
    if (!result.success) errors.push(...result.error.issues);
    else req.params = result.data;
  }

  if (query) {
    const result = query.safeParse(req.query);
    if (!result.success) errors.push(...result.error.issues);
    else req.query = result.data;
  }

  if (errors.length > 0) {
    const formatted = errors.map((e) => ({
      field: e.path.join("."),
      message: e.message,
    }));
    return next(
      Object.assign(new Error("Validation failed"), {
        statusCode: 400,
        isOperational: true,
        errors: formatted,
        // make it behave like a ValidationError for the error handler
        name: "ZodValidationError",
      }),
    );
  }

  next();
};
```

Note: The `validate` middleware parses req.body/params/query through the Zod schema and replaces them with the parsed (and potentially coerced/stripped) data. This means controllers always receive clean, validated data.

#### Step 3.2: Auth validation -- `/Users/techdev/Desktop/payroll/payroll-backend/src/validation/authValidation.js`

```js
import { z } from "zod";

export const loginSchema = {
  body: z.object({
    username: z.string().min(1, "Username is required"),
    password: z.string().min(1, "Password is required"),
  }),
};

export const registerSchema = {
  body: z.object({
    firstName: z.string().min(1, "First name is required").max(50),
    lastName: z.string().min(1, "Last name is required").max(50),
    username: z.string().min(3, "Username must be at least 3 characters").max(30)
      .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores"),
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
      .regex(/[0-9]/, "Password must contain at least one number"),
    contactNo: z.string().optional(),
  }),
};

export const refreshTokenSchema = {
  body: z.object({
    refreshToken: z.string().min(1, "Refresh token is required"),
  }),
};
```

#### Step 3.3: User validation -- `/Users/techdev/Desktop/payroll/payroll-backend/src/validation/userValidation.js`

```js
import { z } from "zod";
import { objectId, idParam, paginationQuery } from "./common.js";

export const createUserSchema = {
  body: z.object({
    firstName: z.string().min(1).max(50),
    lastName: z.string().min(1).max(50),
    username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/),
    email: z.string().email(),
    password: z.string().min(8),
    contactNo: z.string().optional(),
    roles: z.array(objectId).optional(),
    isActive: z.boolean().optional(),
  }),
};

export const updateUserSchema = {
  params: idParam,
  body: z.object({
    firstName: z.string().min(1).max(50).optional(),
    lastName: z.string().min(1).max(50).optional(),
    email: z.string().email().optional(),
    contactNo: z.string().optional(),
    isActive: z.boolean().optional(),
  }),
};

export const getUserSchema = {
  params: idParam,
};

export const listUsersSchema = {
  query: paginationQuery,
};

export const assignRolesSchema = {
  params: idParam,
  body: z.object({
    roleIds: z.array(objectId).min(1, "At least one role ID is required"),
  }),
};
```

#### Step 3.4: Role validation -- `/Users/techdev/Desktop/payroll/payroll-backend/src/validation/roleValidation.js`

```js
import { z } from "zod";
import { objectId, idParam, paginationQuery } from "./common.js";

export const createRoleSchema = {
  body: z.object({
    name: z.string().min(1).max(100),
    slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
    description: z.string().max(500).optional(),
  }),
};

export const updateRoleSchema = {
  params: idParam,
  body: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
  }),
};

export const getRoleSchema = { params: idParam };
export const listRolesSchema = { query: paginationQuery };

export const assignGroupsSchema = {
  params: idParam,
  body: z.object({
    groupIds: z.array(objectId).min(1),
  }),
};

export const assignPermissionsToRoleSchema = {
  params: idParam,
  body: z.object({
    permissionIds: z.array(objectId).min(1),
  }),
};
```

#### Step 3.5: Permission validation -- `/Users/techdev/Desktop/payroll/payroll-backend/src/validation/permissionValidation.js`

```js
import { z } from "zod";
import { idParam, paginationQuery } from "./common.js";

export const getPermissionSchema = { params: idParam };
export const listPermissionsSchema = { query: paginationQuery };
// Permissions are seeded, not created via API; but include for completeness:
export const createPermissionSchema = {
  body: z.object({
    slug: z.string().min(1),
    name: z.string().min(1),
    route: z.string().min(1),
    method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]),
    description: z.string().optional(),
  }),
};
```

#### Step 3.6: Group validation -- `/Users/techdev/Desktop/payroll/payroll-backend/src/validation/groupValidation.js`

```js
import { z } from "zod";
import { objectId, idParam, paginationQuery } from "./common.js";

export const createGroupSchema = {
  body: z.object({
    name: z.string().min(1).max(100),
    slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
    description: z.string().max(500).optional(),
  }),
};

export const updateGroupSchema = {
  params: idParam,
  body: z.object({
    name: z.string().min(1).max(100).optional(),
    slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
    description: z.string().max(500).optional(),
  }),
};

export const getGroupSchema = { params: idParam };
export const listGroupsSchema = { query: paginationQuery };

export const assignPermissionsToGroupSchema = {
  params: idParam,
  body: z.object({
    permissionIds: z.array(objectId).min(1),
  }),
};
```

**Verification**: Write unit tests for validation schemas. Test that valid inputs pass, invalid inputs produce meaningful error objects. These tests can run without a database.

---

### PHASE 4: Auth System (authenticate + authorize + authService)

**Goal**: Build the complete authentication and authorization system from scratch. This is the most critical phase since the current auth is completely broken.

**Dependencies**: Phase 1 (errors, logger, asyncHandler), Phase 2 (User model, userRepository).

#### Step 4.1: Auth Service -- `/Users/techdev/Desktop/payroll/payroll-backend/src/services/authService.js`

```js
import jwt from "jsonwebtoken";
import env from "../config/env.js";
import userRepository from "../repositories/userRepository.js";
import { UnauthorizedError, NotFoundError, ConflictError } from "../errors/index.js";

const authService = {
  generateAccessToken(userId) {
    return jwt.sign({ userId }, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    });
  },

  generateRefreshToken(userId) {
    return jwt.sign({ userId }, env.JWT_REFRESH_SECRET, {
      expiresIn: env.JWT_REFRESH_EXPIRES_IN,
    });
  },

  verifyAccessToken(token) {
    return jwt.verify(token, env.JWT_ACCESS_SECRET);
  },

  verifyRefreshToken(token) {
    return jwt.verify(token, env.JWT_REFRESH_SECRET);
  },

  async login(username, password) {
    const user = await userRepository.findByUsername(username);
    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid credentials");
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      throw new UnauthorizedError("Invalid credentials");
    }

    const accessToken = this.generateAccessToken(user._id);
    const refreshToken = this.generateRefreshToken(user._id);

    // Store refresh token in DB
    await userRepository.updateRefreshToken(user._id, refreshToken);

    // Update last login
    user.lastLoginDate = new Date();
    await user.save();

    return { user, accessToken, refreshToken };
  },

  async register(userData) {
    // Check for existing user
    const existingByEmail = await userRepository.findByEmail(userData.email);
    if (existingByEmail) throw new ConflictError("Email already in use");

    const existingByUsername = await userRepository.findOne({ username: userData.username });
    if (existingByUsername) throw new ConflictError("Username already taken");

    const user = await userRepository.create(userData);

    const accessToken = this.generateAccessToken(user._id);
    const refreshToken = this.generateRefreshToken(user._id);
    await userRepository.updateRefreshToken(user._id, refreshToken);

    return { user, accessToken, refreshToken };
  },

  async refreshTokens(oldRefreshToken) {
    const decoded = this.verifyRefreshToken(oldRefreshToken);
    const user = await userRepository.findByRefreshToken(oldRefreshToken);

    if (!user || user._id.toString() !== decoded.userId) {
      throw new UnauthorizedError("Invalid refresh token");
    }

    const accessToken = this.generateAccessToken(user._id);
    const refreshToken = this.generateRefreshToken(user._id);
    await userRepository.updateRefreshToken(user._id, refreshToken);

    return { accessToken, refreshToken };
  },

  async logout(userId) {
    await userRepository.updateRefreshToken(userId, null);
  },
};

export default authService;
```

Key improvements: Separate access/refresh secrets. Refresh token stored in DB and rotated on every refresh. Logout invalidates the refresh token. No default passwords. Uses error classes instead of returning status codes.

#### Step 4.2: Authenticate Middleware -- `/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/authenticate.js`

```js
import authService from "../services/authService.js";
import userRepository from "../repositories/userRepository.js";
import { UnauthorizedError } from "../errors/index.js";

const authenticate = async (req, _res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedError("No token provided");
    }

    const token = authHeader.split(" ")[1];
    const decoded = authService.verifyAccessToken(token);

    const user = await userRepository.findById(decoded.userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedError("User not found or inactive");
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return next(new UnauthorizedError(error.message));
    }
    next(error);
  }
};

export default authenticate;
```

Key fix: Does NOT re-parse the token itself. Delegates to `authService.verifyAccessToken`. Passes errors to `next()` instead of manually sending responses. This lets the centralized error handler format the response.

#### Step 4.3: Authorize Middleware -- `/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/authorize.js`

```js
import { match } from "path-to-regexp";
import { ForbiddenError } from "../errors/index.js";
import Role from "../models/Role.js";

/**
 * Authorization middleware.
 * Must be used AFTER authenticate middleware (req.user must exist).
 * Checks if the user's roles grant permission for the current route + method.
 */
const authorize = async (req, _res, next) => {
  try {
    const user = req.user;
    const currentPath = req.originalUrl.split("?")[0]; // strip query string
    const currentMethod = req.method.toUpperCase();

    // Populate user's roles with groups and permissions
    const populatedUser = await user.populate({
      path: "roles",
      populate: [
        { path: "groups", populate: { path: "permissions" } },
        { path: "permissions" },
      ],
    });

    // Flatten all permissions from:
    // 1. Direct permissions on roles
    // 2. Permissions from groups on roles
    const allPermissions = new Set();

    for (const role of populatedUser.roles) {
      // Direct permissions
      for (const perm of role.permissions) {
        allPermissions.add(`${perm.method}:${perm.route}`);
      }
      // Group permissions
      for (const group of role.groups) {
        for (const perm of group.permissions) {
          allPermissions.add(`${perm.method}:${perm.route}`);
        }
      }
    }

    // Check if any permission matches the current request
    const hasPermission = [...allPermissions].some((permKey) => {
      const [method, route] = permKey.split(":");
      if (method !== currentMethod) return false;

      const routeMatcher = match(route, { decode: decodeURIComponent });
      return routeMatcher(currentPath);
    });

    if (!hasPermission) {
      throw new ForbiddenError("You do not have permission to access this resource");
    }

    next();
  } catch (error) {
    next(error);
  }
};

export default authorize;
```

Key fixes:
- Uses `req.user` from authenticate (no JWT re-verification).
- Properly populates the full chain: Roles -> Groups -> Permissions AND Roles -> Permissions (direct).
- Defines `currentPath` using `req.originalUrl`.
- Matches both method AND route (current code only matches route).
- Uses Set to deduplicate permissions.
- Passes errors to `next()`.

#### Step 4.4: Auth Controller -- `/Users/techdev/Desktop/payroll/payroll-backend/src/controllers/authController.js`

```js
import authService from "../services/authService.js";
import asyncHandler from "../lib/asyncHandler.js";
import { sendSuccess, sendCreated } from "../lib/response.js";

const authController = {
  login: asyncHandler(async (req, res) => {
    const { username, password } = req.body;
    const { user, accessToken, refreshToken } = await authService.login(username, password);

    sendSuccess(res, {
      data: { user, accessToken, refreshToken },
      message: "Login successful",
    });
  }),

  register: asyncHandler(async (req, res) => {
    const { user, accessToken, refreshToken } = await authService.register(req.body);

    sendCreated(res, {
      data: { user, accessToken, refreshToken },
      message: "Registration successful",
    });
  }),

  refreshToken: asyncHandler(async (req, res) => {
    const { refreshToken: oldToken } = req.body;
    const { accessToken, refreshToken } = await authService.refreshTokens(oldToken);

    sendSuccess(res, {
      data: { accessToken, refreshToken },
      message: "Token refreshed",
    });
  }),

  logout: asyncHandler(async (req, res) => {
    await authService.logout(req.user._id);
    sendSuccess(res, { message: "Logged out successfully" });
  }),

  me: asyncHandler(async (req, res) => {
    sendSuccess(res, { data: { user: req.user } });
  }),
};

export default authController;
```

#### Step 4.5: Auth Routes -- `/Users/techdev/Desktop/payroll/payroll-backend/src/routes/authRoutes.js`

```js
import { Router } from "express";
import authController from "../controllers/authController.js";
import { validate } from "../validation/common.js";
import { loginSchema, registerSchema, refreshTokenSchema } from "../validation/authValidation.js";
import authenticate from "../middlewares/authenticate.js";
import { authLimiter } from "../config/rateLimiter.js";

const router = Router();

router.post("/login", authLimiter, validate(loginSchema), authController.login);
router.post("/register", authLimiter, validate(registerSchema), authController.register);
router.post("/refresh-token", validate(refreshTokenSchema), authController.refreshToken);
router.post("/logout", authenticate, authController.logout);
router.get("/me", authenticate, authController.me);

export default router;
```

**Verification**: After Phase 4, you can test the full auth flow manually:
1. POST /api/v1/auth/register -- creates user, returns tokens
2. POST /api/v1/auth/login -- returns tokens
3. GET /api/v1/auth/me with Bearer token -- returns user
4. POST /api/v1/auth/refresh-token -- returns new tokens
5. POST /api/v1/auth/logout -- invalidates refresh token

---

### PHASE 5: Business Services, Controllers, and Routes (CRUD)

**Goal**: Build all the CRUD operations for Users, Roles, Permissions, and Groups with proper validation, pagination, and consistent responses.

**Dependencies**: Phase 2 (repositories), Phase 3 (validation), Phase 4 (auth middleware).

#### Step 5.1: User Service -- `/Users/techdev/Desktop/payroll/payroll-backend/src/services/userService.js`

```js
import userRepository from "../repositories/userRepository.js";
import roleRepository from "../repositories/roleRepository.js";
import { NotFoundError, ConflictError } from "../errors/index.js";

const userService = {
  async getAllUsers(query) {
    const { page, limit } = query;
    return userRepository.findAll({
      page,
      limit,
      populate: [{ path: "roles", select: "name slug" }],
    });
  },

  async getUserById(id) {
    const user = await userRepository.findById(id, {
      populate: [{ path: "roles", select: "name slug description" }],
    });
    if (!user) throw new NotFoundError("User");
    return user;
  },

  async createUser(userData) {
    // Check for duplicates
    const existingEmail = await userRepository.findByEmail(userData.email);
    if (existingEmail) throw new ConflictError("Email already in use");

    const existingUsername = await userRepository.findOne({ username: userData.username });
    if (existingUsername) throw new ConflictError("Username already taken");

    return userRepository.create(userData);
  },

  async updateUser(id, updateData) {
    const user = await userRepository.updateById(id, updateData);
    if (!user) throw new NotFoundError("User");
    return user;
  },

  async deleteUser(id) {
    const user = await userRepository.softDeleteById(id);
    if (!user) throw new NotFoundError("User");
    return user;
  },

  async assignRoles(userId, roleIds) {
    // Verify user exists
    const user = await userRepository.findById(userId);
    if (!user) throw new NotFoundError("User");

    // Verify all roles exist
    for (const roleId of roleIds) {
      const role = await roleRepository.findById(roleId);
      if (!role) throw new NotFoundError(`Role ${roleId}`);
    }

    return userRepository.assignRoles(userId, roleIds);
  },

  async getUserPermissions(userId) {
    const user = await userRepository.findById(userId, {
      populate: [{
        path: "roles",
        populate: [
          { path: "groups", populate: { path: "permissions" } },
          { path: "permissions" },
        ],
      }],
    });
    if (!user) throw new NotFoundError("User");

    // Flatten all permissions
    const permissionMap = new Map();
    for (const role of user.roles) {
      for (const perm of role.permissions) {
        permissionMap.set(perm._id.toString(), perm);
      }
      for (const group of role.groups) {
        for (const perm of group.permissions) {
          permissionMap.set(perm._id.toString(), perm);
        }
      }
    }

    return [...permissionMap.values()];
  },
};

export default userService;
```

Key improvement: `deleteUser` does a soft delete. `getAllUsers` supports pagination. `getUserPermissions` properly resolves the full Role -> Group -> Permission chain.

#### Step 5.2: Role Service -- `/Users/techdev/Desktop/payroll/payroll-backend/src/services/roleService.js`

```js
import roleRepository from "../repositories/roleRepository.js";
import groupRepository from "../repositories/groupRepository.js";
import permissionRepository from "../repositories/permissionRepository.js";
import { NotFoundError, ConflictError, AppError } from "../errors/index.js";

const roleService = {
  async getAllRoles(query) {
    return roleRepository.findAll({ page: query.page, limit: query.limit });
  },

  async getRoleById(id) {
    const role = await roleRepository.findByIdWithGroupsAndPermissions(id);
    if (!role) throw new NotFoundError("Role");
    return role;
  },

  async getRoleBySlug(slug) {
    const role = await roleRepository.findBySlug(slug);
    if (!role) throw new NotFoundError("Role");
    return role;
  },

  async createRole(data) {
    const existing = await roleRepository.findBySlug(data.slug);
    if (existing) throw new ConflictError("Role with this slug already exists");
    return roleRepository.create(data);
  },

  async updateRole(id, data) {
    const role = await roleRepository.updateById(id, data);
    if (!role) throw new NotFoundError("Role");
    return role;
  },

  async deleteRole(id) {
    const role = await roleRepository.findById(id);
    if (!role) throw new NotFoundError("Role");
    if (role.isSystem) throw new AppError("Cannot delete a system role", 403);
    return roleRepository.deleteById(id);
  },

  async assignGroups(roleId, groupIds) {
    const role = await roleRepository.findById(roleId);
    if (!role) throw new NotFoundError("Role");

    for (const gid of groupIds) {
      const group = await groupRepository.findById(gid);
      if (!group) throw new NotFoundError(`Group ${gid}`);
    }

    return roleRepository.assignGroups(roleId, groupIds);
  },

  async assignPermissions(roleId, permissionIds) {
    const role = await roleRepository.findById(roleId);
    if (!role) throw new NotFoundError("Role");

    for (const pid of permissionIds) {
      const perm = await permissionRepository.findById(pid);
      if (!perm) throw new NotFoundError(`Permission ${pid}`);
    }

    return roleRepository.assignPermissions(roleId, permissionIds);
  },
};

export default roleService;
```

#### Step 5.3: Permission Service -- `/Users/techdev/Desktop/payroll/payroll-backend/src/services/permissionService.js`

```js
import permissionRepository from "../repositories/permissionRepository.js";
import { NotFoundError } from "../errors/index.js";

const permissionService = {
  async getAllPermissions(query) {
    return permissionRepository.findAll({ page: query.page, limit: query.limit });
  },

  async getPermissionById(id) {
    const perm = await permissionRepository.findById(id);
    if (!perm) throw new NotFoundError("Permission");
    return perm;
  },

  async createPermission(data) {
    return permissionRepository.create(data);
  },

  async updatePermission(id, data) {
    const perm = await permissionRepository.updateById(id, data);
    if (!perm) throw new NotFoundError("Permission");
    return perm;
  },

  async deletePermission(id) {
    const perm = await permissionRepository.deleteById(id);
    if (!perm) throw new NotFoundError("Permission");
    return perm;
  },
};

export default permissionService;
```

#### Step 5.4: Group Service -- `/Users/techdev/Desktop/payroll/payroll-backend/src/services/groupService.js`

```js
import groupRepository from "../repositories/groupRepository.js";
import permissionRepository from "../repositories/permissionRepository.js";
import { NotFoundError, ConflictError } from "../errors/index.js";

const groupService = {
  async getAllGroups(query) {
    return groupRepository.findAll({ page: query.page, limit: query.limit });
  },

  async getAllGroupsWithPermissions() {
    return groupRepository.findAllWithPermissions();
  },

  async getGroupById(id) {
    const group = await groupRepository.findById(id, { populate: ["permissions"] });
    if (!group) throw new NotFoundError("Group");
    return group;
  },

  async createGroup(data) {
    const existing = await groupRepository.findBySlug(data.slug);
    if (existing) throw new ConflictError("Group with this slug already exists");
    return groupRepository.create(data);
  },

  async updateGroup(id, data) {
    const group = await groupRepository.updateById(id, data);
    if (!group) throw new NotFoundError("Group");
    return group;
  },

  async deleteGroup(id) {
    const group = await groupRepository.deleteById(id);
    if (!group) throw new NotFoundError("Group");
    return group;
  },

  async assignPermissions(groupId, permissionIds) {
    const group = await groupRepository.findById(groupId);
    if (!group) throw new NotFoundError("Group");

    for (const pid of permissionIds) {
      const perm = await permissionRepository.findById(pid);
      if (!perm) throw new NotFoundError(`Permission ${pid}`);
    }

    return groupRepository.assignPermissions(groupId, permissionIds);
  },
};

export default groupService;
```

#### Step 5.5: Controllers (all follow the same pattern)

Example -- `/Users/techdev/Desktop/payroll/payroll-backend/src/controllers/userController.js`:

```js
import userService from "../services/userService.js";
import asyncHandler from "../lib/asyncHandler.js";
import { sendSuccess, sendCreated } from "../lib/response.js";

const userController = {
  getUsers: asyncHandler(async (req, res) => {
    const result = await userService.getAllUsers(req.query);
    sendSuccess(res, { data: result.data, meta: result.meta });
  }),

  getUser: asyncHandler(async (req, res) => {
    const user = await userService.getUserById(req.params.id);
    sendSuccess(res, { data: user });
  }),

  createUser: asyncHandler(async (req, res) => {
    const user = await userService.createUser(req.body);
    sendCreated(res, { data: user, message: "User created successfully" });
  }),

  updateUser: asyncHandler(async (req, res) => {
    const user = await userService.updateUser(req.params.id, req.body);
    sendSuccess(res, { data: user, message: "User updated successfully" });
  }),

  deleteUser: asyncHandler(async (req, res) => {
    await userService.deleteUser(req.params.id);
    sendSuccess(res, { message: "User deleted successfully" });
  }),

  assignRoles: asyncHandler(async (req, res) => {
    const user = await userService.assignRoles(req.params.id, req.body.roleIds);
    sendSuccess(res, { data: user, message: "Roles assigned successfully" });
  }),

  getPermissions: asyncHandler(async (req, res) => {
    const permissions = await userService.getUserPermissions(req.params.id);
    sendSuccess(res, { data: permissions });
  }),
};

export default userController;
```

The role, permission, and group controllers follow the exact same pattern. Each method is wrapped in `asyncHandler`. Each uses `sendSuccess` or `sendCreated`. No try/catch anywhere. All errors flow to the centralized error handler.

#### Step 5.6: Routes with validation

`/Users/techdev/Desktop/payroll/payroll-backend/src/routes/userRoutes.js`:
```js
import { Router } from "express";
import userController from "../controllers/userController.js";
import { validate } from "../validation/common.js";
import {
  createUserSchema,
  updateUserSchema,
  getUserSchema,
  listUsersSchema,
  assignRolesSchema,
} from "../validation/userValidation.js";

const router = Router();

router.get("/", validate(listUsersSchema), userController.getUsers);
router.get("/:id", validate(getUserSchema), userController.getUser);
router.post("/", validate(createUserSchema), userController.createUser);
router.patch("/:id", validate(updateUserSchema), userController.updateUser);
router.delete("/:id", validate(getUserSchema), userController.deleteUser);
router.patch("/:id/assign-roles", validate(assignRolesSchema), userController.assignRoles);
router.get("/:id/permissions", validate(getUserSchema), userController.getPermissions);

export default router;
```

`/Users/techdev/Desktop/payroll/payroll-backend/src/routes/groupRoutes.js` -- note the route is now `/groups` not `/permission-group`:
```js
import { Router } from "express";
import groupController from "../controllers/groupController.js";
import { validate } from "../validation/common.js";
import {
  createGroupSchema,
  updateGroupSchema,
  getGroupSchema,
  listGroupsSchema,
  assignPermissionsToGroupSchema,
} from "../validation/groupValidation.js";

const router = Router();

router.get("/", validate(listGroupsSchema), groupController.getGroups);
router.get("/with-permissions", groupController.getGroupsWithPermissions);
router.get("/:id", validate(getGroupSchema), groupController.getGroup);
router.post("/", validate(createGroupSchema), groupController.createGroup);
router.patch("/:id", validate(updateGroupSchema), groupController.updateGroup);
router.delete("/:id", validate(getGroupSchema), groupController.deleteGroup);
router.post("/:id/assign-permissions", validate(assignPermissionsToGroupSchema), groupController.assignPermissions);

export default router;
```

#### Step 5.7: Route index -- `/Users/techdev/Desktop/payroll/payroll-backend/src/routes/index.js`

```js
import { Router } from "express";
import authRoutes from "./authRoutes.js";
import userRoutes from "./userRoutes.js";
import roleRoutes from "./roleRoutes.js";
import permissionRoutes from "./permissionRoutes.js";
import groupRoutes from "./groupRoutes.js";
import authenticate from "../middlewares/authenticate.js";
import authorize from "../middlewares/authorize.js";

const router = Router();

// Public routes
router.use("/auth", authRoutes);

// Protected routes -- require authentication + authorization
router.use("/users", authenticate, authorize, userRoutes);
router.use("/roles", authenticate, authorize, roleRoutes);
router.use("/permissions", authenticate, authorize, permissionRoutes);
router.use("/groups", authenticate, authorize, groupRoutes);

export default router;
```

Key change: Authentication and authorization are applied per-subrouter in the route index, not in `app.js`. This is cleaner because auth routes are clearly separated. The auth routes handle their own authentication where needed (e.g., logout requires authenticate, login does not).

**Verification**: After Phase 5, every CRUD endpoint should work end-to-end:
- Login and get a token
- Use the token to create/read/update/delete users, roles, permissions, groups
- Assign roles to users, groups to roles, permissions to groups
- Verify pagination works on all list endpoints
- Verify validation rejects bad input with clear error messages
- Verify authorization blocks unpermitted routes

---

### PHASE 6: Seeders

**Goal**: Rewrite seeders to be idempotent, properly ordered, and runnable via `pnpm seed`.

**Dependencies**: Phase 2 (models), Phase 5 (services, repositories).

#### Step 6.1: Permission config -- `/Users/techdev/Desktop/payroll/payroll-backend/src/config/permissions.js`

Update the permission definitions to match the new route structure:

```js
export const permissionDefinitions = [
  // Users
  { slug: "list-users", name: "List Users", route: "/api/v1/users", method: "GET", description: "List all users" },
  { slug: "get-user", name: "Get User", route: "/api/v1/users/:id", method: "GET", description: "Get user detail" },
  { slug: "create-user", name: "Create User", route: "/api/v1/users", method: "POST", description: "Create a user" },
  { slug: "update-user", name: "Update User", route: "/api/v1/users/:id", method: "PATCH", description: "Update a user" },
  { slug: "delete-user", name: "Delete User", route: "/api/v1/users/:id", method: "DELETE", description: "Delete a user" },
  { slug: "assign-user-roles", name: "Assign User Roles", route: "/api/v1/users/:id/assign-roles", method: "PATCH", description: "Assign roles to a user" },
  { slug: "get-user-permissions", name: "Get User Permissions", route: "/api/v1/users/:id/permissions", method: "GET", description: "Get user permissions" },

  // Roles
  { slug: "list-roles", name: "List Roles", route: "/api/v1/roles", method: "GET", description: "List all roles" },
  { slug: "get-role", name: "Get Role", route: "/api/v1/roles/:id", method: "GET", description: "Get role detail" },
  { slug: "create-role", name: "Create Role", route: "/api/v1/roles", method: "POST", description: "Create a role" },
  { slug: "update-role", name: "Update Role", route: "/api/v1/roles/:id", method: "PATCH", description: "Update a role" },
  { slug: "delete-role", name: "Delete Role", route: "/api/v1/roles/:id", method: "DELETE", description: "Delete a role" },
  { slug: "assign-role-groups", name: "Assign Role Groups", route: "/api/v1/roles/:id/assign-groups", method: "PATCH", description: "Assign groups to role" },
  { slug: "assign-role-permissions", name: "Assign Role Permissions", route: "/api/v1/roles/:id/assign-permissions", method: "PATCH", description: "Assign permissions to role" },

  // Permissions
  { slug: "list-permissions", name: "List Permissions", route: "/api/v1/permissions", method: "GET", description: "List all permissions" },
  { slug: "get-permission", name: "Get Permission", route: "/api/v1/permissions/:id", method: "GET", description: "Get permission detail" },

  // Groups
  { slug: "list-groups", name: "List Groups", route: "/api/v1/groups", method: "GET", description: "List all groups" },
  { slug: "get-groups-with-permissions", name: "Get Groups With Permissions", route: "/api/v1/groups/with-permissions", method: "GET", description: "List groups with their permissions" },
  { slug: "get-group", name: "Get Group", route: "/api/v1/groups/:id", method: "GET", description: "Get group detail" },
  { slug: "create-group", name: "Create Group", route: "/api/v1/groups", method: "POST", description: "Create a group" },
  { slug: "update-group", name: "Update Group", route: "/api/v1/groups/:id", method: "PATCH", description: "Update a group" },
  { slug: "delete-group", name: "Delete Group", route: "/api/v1/groups/:id", method: "DELETE", description: "Delete a group" },
  { slug: "assign-group-permissions", name: "Assign Group Permissions", route: "/api/v1/groups/:id/assign-permissions", method: "POST", description: "Assign permissions to group" },
];
```

#### Step 6.2: Seeder orchestrator -- `/Users/techdev/Desktop/payroll/payroll-backend/src/seeders/index.js`

```js
import "../config/env.js";   // load env vars
import connectDB from "../config/database.js";
import logger from "../lib/logger.js";
import { seedPermissions } from "./permissionSeeder.js";
import { seedGroups } from "./groupSeeder.js";
import { seedRoles } from "./roleSeeder.js";
import { seedUsers } from "./userSeeder.js";
import mongoose from "mongoose";

const seed = async () => {
  try {
    await connectDB();
    logger.info("Starting database seeding...");

    // Order matters: permissions -> groups -> roles -> users
    await seedPermissions();
    await seedGroups();
    await seedRoles();
    await seedUsers();

    logger.info("Database seeding completed successfully");
  } catch (error) {
    logger.error("Seeding failed:", error);
  } finally {
    await mongoose.connection.close();
    process.exit(0);
  }
};

seed();
```

Each individual seeder should be idempotent (use upsert logic), await all database operations, and use the logger instead of console.log. The `permissionSeeder` should use `bulkWrite` with `updateOne + upsert: true` for efficiency.

**Verification**: Run `pnpm seed` and verify:
1. Permissions are created/updated
2. Groups are created with all permissions assigned
3. Admin role is created with the management group
4. Admin user is created with the Admin role and a configurable password (from env var `ADMIN_DEFAULT_PASSWORD` or a secure random password logged once)

---

### PHASE 7: Testing

**Goal**: Add integration tests for the critical auth flow and CRUD operations.

**Dependencies**: Phase 5 complete (all routes working).

#### Test Structure

```
tests/
  setup.js             (global setup: in-memory MongoDB, app instance)
  teardown.js          (close connections)
  auth.test.js         (register, login, refresh, logout, me)
  users.test.js        (CRUD + assign roles)
  roles.test.js        (CRUD + assign groups/permissions)
  permissions.test.js  (list, get by id)
  groups.test.js       (CRUD + assign permissions)
  helpers/
    createTestUser.js  (helper to create authenticated user for tests)
```

Use `jest` + `supertest` for HTTP-level integration tests. Use `mongodb-memory-server` for an in-memory MongoDB instance (add as a devDependency).

Add to `package.json`:
```json
"devDependencies": {
  "mongodb-memory-server": "^9.0.0"
}
```

**Verification**: `pnpm test` runs all tests and they pass.

---

### PHASE 8: Documentation

**Goal**: Write comprehensive documentation.

**Dependencies**: All previous phases complete.

#### Step 8.1: Update CLAUDE.md -- `/Users/techdev/Desktop/payroll/payroll-backend/CLAUDE.md`

The new CLAUDE.md should document:
- All commands: `pnpm dev`, `pnpm start`, `pnpm seed`, `pnpm test`, `pnpm lint`, `pnpm lint:fix`, `pnpm format`
- Docker commands: `docker-compose up`, `docker-compose up -d mongo`
- Environment: ES modules, Node 20+, env validation on startup
- Architecture: The full layered pattern with all layers and how they interact
- Auth system: JWT dual-token flow, authenticate vs authorize middleware
- Error handling: Error classes, centralized handler, asyncHandler pattern
- Validation: Zod schemas, validate middleware, how to add a new validation
- Response format: Exact JSON shape for success and error responses
- How to add a new entity (new model, repo, service, controller, routes, validation -- checklist)
- Seeder execution order

#### Step 8.2: Write README.md -- `/Users/techdev/Desktop/payroll/payroll-backend/README.md`

Sections:
- Project overview
- Prerequisites (Node 20+, pnpm, Docker optional)
- Quick start (clone, copy .env.example, pnpm install, pnpm seed, pnpm dev)
- Docker quick start
- API endpoints table
- Environment variables reference
- Architecture overview
- Testing
- Contributing guidelines

---

## File Deletion Plan

The following files from the current codebase should be **deleted** (they are replaced by new equivalents or no longer needed):

| File to Delete | Reason |
|---|---|
| `/Users/techdev/Desktop/payroll/payroll-backend/.env.dev` | Real credentials committed; replaced by `.env.example` |
| `/Users/techdev/Desktop/payroll/payroll-backend/env.local` | Real credentials; replaced by `.env.example` |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/setSession.js` | Hardcoded session cookie; no-op. Removed entirely. |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/logRequest.js` | DB-based logging replaced by Morgan+Winston |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/models/logModel.js` | No longer logging to MongoDB |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/routes/protectedRoutes.js` | Broken imports, never mounted, concept replaced by route index |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/utils/generateResponse.js` | Replaced by `src/lib/response.js` |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/utils/errorHandler.js` | Replaced by `src/middlewares/errorHandler.js` |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/utils/rateLimitter.js` | Replaced by `src/config/rateLimiter.js` (typo fixed) |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/utils/routeUtils.js` | `normalizeRoute` was fragile; authorize middleware now uses `path-to-regexp` directly |
| `/Users/techdev/Desktop/payroll/payroll-backend/src/config/appConfigs.js` | `allowedOrigins` moved to `cors.js`; `staticAdmin` removed |
| `/Users/techdev/Desktop/payroll/payroll-backend/package-lock.json` | Using pnpm, not npm; this is stale |

---

## Dependency Graph Summary

```
Phase 0 (Scaffolding)
  |
Phase 1 (Core Infrastructure)
  |
  +-- Phase 2 (Models + BaseRepository)
  |     |
  |     +-- Phase 3 (Validation Schemas)  [can run in parallel with Phase 2]
  |     |
  |     +-- Phase 4 (Auth System)
  |           |
  |           Phase 5 (CRUD Services + Controllers + Routes)
  |             |
  |             Phase 6 (Seeders)
  |             |
  |             Phase 7 (Testing)
  |
  Phase 8 (Documentation)  [can start after Phase 5, finalize after Phase 7]
```

Phases 2 and 3 can be developed in parallel since validation schemas only depend on Zod (Phase 1 dependency), not on models. Phase 8 documentation can be started as soon as Phase 5 is complete, but should be finalized after testing confirms everything works.

---

## Key Architectural Decisions Rationale

1. **Zod over express-validator**: express-validator couples validation to route definition with chained method calls. Zod schemas are standalone objects that can be composed, reused, and tested independently. The `validate` middleware factory provides a clean separation.

2. **BaseRepository class**: Eliminates the inconsistency where only User had a repository. Every entity now goes through the same CRUD interface with built-in pagination. Entity-specific queries are added as methods on the subclass.

3. **Error classes with `isOperational` flag**: Allows the centralized error handler to distinguish between expected errors (wrong password, not found) and programming bugs (null pointer, syntax error). Operational errors get clean messages; bugs get logged with full stack traces.

4. **`asyncHandler` wrapper**: Eliminates the repetitive try/catch in every controller. Errors thrown anywhere in the async chain automatically flow to the centralized error handler.

5. **Auth middleware separation**: `authenticate` only verifies the JWT and attaches `req.user`. `authorize` only checks RBAC permissions. Neither does the other's job. They are applied in sequence on protected routes.

6. **Soft delete on User model**: The existing schema had a `deleted_at` field but hard-deleted users. The query middleware approach (`pre(/^find/)`) means all existing queries automatically exclude soft-deleted users without any code changes.

7. **Morgan -> Winston for HTTP logging**: Replaces the per-request MongoDB write with a lightweight stream to Winston. In production, Winston writes to files. In development, it writes to the console with colors.

8. **Route naming**: Standardized to `/groups` instead of `/permission-group`. The permission config definitions now match the actual mounted routes.

### Critical Files for Implementation

- `/Users/techdev/Desktop/payroll/payroll-backend/src/config/env.js` - Foundation: Every other module imports this for validated environment variables. Must be built first.
- `/Users/techdev/Desktop/payroll/payroll-backend/src/errors/AppError.js` - Defines all custom error classes used by every service, controller, and middleware throughout the application.
- `/Users/techdev/Desktop/payroll/payroll-backend/src/repositories/BaseRepository.js` - Shared CRUD + pagination logic inherited by all entity repositories. Establishes the data access pattern.
- `/Users/techdev/Desktop/payroll/payroll-backend/src/middlewares/authorize.js` - The most complex middleware: resolves User -> Roles -> Groups -> Permissions chain and matches against current route. The current version has syntax errors; this must work correctly.
- `/Users/techdev/Desktop/payroll/payroll-backend/src/validation/common.js` - Contains the `validate` middleware factory and shared schemas (objectId, pagination). Every route depends on this for input validation.