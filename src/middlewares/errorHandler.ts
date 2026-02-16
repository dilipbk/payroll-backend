import type { Request, Response, NextFunction } from "express";
import { AppError, ValidationError, TooManyRequestsError } from "../errors/index.ts";
import logger from "../lib/logger.ts";
import env from "../config/env.ts";

interface MongooseDuplicateKeyError extends Error {
  code: number;
  keyPattern: Record<string, unknown>;
}

interface MongooseCastError extends Error {
  name: "CastError";
  path: string;
  value: unknown;
}

interface ZodValidationError extends Error {
  name: "ZodValidationError";
  statusCode: number;
  isOperational: boolean;
  errors: Array<{ field: string; message: string }>;
}

const errorHandler = (err: Error & Record<string, unknown>, _req: Request, res: Response, _next: NextFunction): void => {
  if ("isOperational" in err && err.isOperational) {
    logger.warn(err.message);
  } else {
    logger.error("Unexpected error:", err);
  }

  // Mongoose validation error
  if (err.name === "ValidationError" && "errors" in err && !("isOperational" in err && err.isOperational)) {
    const mongooseErrors = err.errors as Record<string, { path: string; message: string }>;
    const errors = Object.values(mongooseErrors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    res.status(400).json({ success: false, message: "Validation failed", errors });
    return;
  }

  // Mongoose duplicate key error
  if ("code" in err && (err as unknown as MongooseDuplicateKeyError).code === 11000) {
    const field = Object.keys((err as unknown as MongooseDuplicateKeyError).keyPattern)[0];
    res.status(409).json({
      success: false,
      message: `Duplicate value for field: ${field}`,
    });
    return;
  }

  // Mongoose CastError (invalid ObjectId)
  if (err.name === "CastError") {
    const castErr = err as unknown as MongooseCastError;
    res.status(400).json({
      success: false,
      message: `Invalid ${castErr.path}: ${castErr.value}`,
    });
    return;
  }

  // JWT errors
  if (err.name === "JsonWebTokenError") {
    res.status(401).json({ success: false, message: "Invalid token" });
    return;
  }
  if (err.name === "TokenExpiredError") {
    res.status(401).json({ success: false, message: "Token expired" });
    return;
  }

  // Zod validation error
  if (err.name === "ZodError" && "issues" in err) {
    const issues = err.issues as Array<{ path: (string | number)[]; message: string }>;
    const errors = issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    res.status(400).json({ success: false, message: "Validation failed", errors });
    return;
  }

  // Custom ZodValidationError from validate middleware
  if (err.name === "ZodValidationError") {
    const zodErr = err as unknown as ZodValidationError;
    res.status(zodErr.statusCode).json({
      success: false,
      message: zodErr.message,
      errors: zodErr.errors,
    });
    return;
  }

  // Custom ValidationError
  if (err instanceof ValidationError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errors: err.errors,
    });
    return;
  }

  // Rate limit error (must be checked before generic AppError)
  if (err instanceof TooManyRequestsError) {
    if (err.retryAfter) {
      res.set("Retry-After", String(err.retryAfter));
    }
    res.status(err.statusCode).json({ success: false, message: err.message });
    return;
  }

  // Custom AppError subclasses
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
    return;
  }

  // Unknown errors
  const statusCode = ("statusCode" in err ? err.statusCode : 500) as number;
  res.status(statusCode).json({
    success: false,
    message: env.NODE_ENV === "production" ? "Internal server error" : err.message,
    ...(env.NODE_ENV !== "production" && { stack: err.stack }),
  });
};

export default errorHandler;
