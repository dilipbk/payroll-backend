import { z } from "zod";
import { objectId, idParam, paginationQuery } from "./common.ts";

export const createUserSchema = {
  body: z.object({
    firstName: z.string().min(1).max(50),
    lastName: z.string().min(1).max(50),
    username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/),
    email: z.string().email(),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
      .regex(/[0-9]/, "Password must contain at least one number"),
    contactNo: z.string().optional(),
    roles: z.array(objectId).optional(),
    isActive: z.boolean().optional(),
  }),
} as const;

export const updateUserSchema = {
  params: idParam,
  body: z.object({
    firstName: z.string().min(1).max(50).optional(),
    lastName: z.string().min(1).max(50).optional(),
    email: z.string().email().optional(),
    contactNo: z.string().optional(),
    isActive: z.boolean().optional(),
  }),
} as const;

export const getUserSchema = {
  params: idParam,
} as const;

export const listUsersSchema = {
  query: paginationQuery,
} as const;

export const assignRolesSchema = {
  params: idParam,
  body: z.object({
    roleIds: z.array(objectId).min(1, "At least one role ID is required"),
  }),
} as const;

export type CreateUserBody = z.infer<typeof createUserSchema.body>;
export type UpdateUserBody = z.infer<typeof updateUserSchema.body>;
export type AssignRolesBody = z.infer<typeof assignRolesSchema.body>;
