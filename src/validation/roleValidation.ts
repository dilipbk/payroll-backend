import { z } from "zod";
import { objectId, idParam, paginationQuery } from "./common.ts";

export const createRoleSchema = {
  body: z.object({
    name: z.string().min(1).max(100),
    slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
    description: z.string().max(500).optional(),
  }),
} as const;

export const updateRoleSchema = {
  params: idParam,
  body: z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
  }),
} as const;

export const getRoleSchema = { params: idParam } as const;
export const listRolesSchema = { query: paginationQuery } as const;

export const assignGroupsSchema = {
  params: idParam,
  body: z.object({
    groupIds: z.array(objectId).min(1),
  }),
} as const;

export const assignPermissionsToRoleSchema = {
  params: idParam,
  body: z.object({
    permissionIds: z.array(objectId).min(1),
  }),
} as const;

export type CreateRoleBody = z.infer<typeof createRoleSchema.body>;
export type UpdateRoleBody = z.infer<typeof updateRoleSchema.body>;
export type AssignGroupsBody = z.infer<typeof assignGroupsSchema.body>;
export type AssignPermissionsBody = z.infer<typeof assignPermissionsToRoleSchema.body>;
