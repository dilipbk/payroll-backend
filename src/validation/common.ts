import { z } from "zod";
import type { ZodIssue } from "zod";
import mongoose from "mongoose";
import type { Request, Response, NextFunction } from "express";
import type { ValidationSchema } from "../types/index.ts";

export const objectId = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), { message: "Invalid ObjectId" });

export const paginationQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  sort: z.string().optional(),
});

export const idParam = z.object({
  id: objectId,
});

export const validate = (schema: ValidationSchema) => (req: Request, _res: Response, next: NextFunction): void => {
  const { body, params, query } = schema;
  const errors: ZodIssue[] = [];

  if (body) {
    const result = body.safeParse(req.body);
    if (!result.success) errors.push(...result.error.issues);
    else req.body = result.data;
  }

  if (params) {
    const result = params.safeParse(req.params);
    if (!result.success) errors.push(...result.error.issues);
    else req.params = result.data as typeof req.params;
  }

  if (query) {
    const result = query.safeParse(req.query);
    if (!result.success) errors.push(...result.error.issues);
    else req.query = result.data as typeof req.query;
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
        name: "ZodValidationError",
      }),
    );
  }

  next();
};
