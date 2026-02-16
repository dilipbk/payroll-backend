import { z } from "zod";
import { objectId, idParam, paginationQuery } from "./common.ts";

export const createGroupSchema = {
  body: z.object({
    name: z.string().min(1).max(100),
    slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
    description: z.string().max(500).optional(),
  }),
} as const;

export const updateGroupSchema = {
  params: idParam,
  body: z.object({
    name: z.string().min(1).max(100).optional(),
    slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
    description: z.string().max(500).optional(),
  }),
} as const;

export const getGroupSchema = { params: idParam } as const;
export const listGroupsSchema = { query: paginationQuery } as const;

export const assignPermissionsToGroupSchema = {
  params: idParam,
  body: z.object({
    permissionIds: z.array(objectId).min(1),
  }),
} as const;

export type CreateGroupBody = z.infer<typeof createGroupSchema.body>;
export type UpdateGroupBody = z.infer<typeof updateGroupSchema.body>;
export type AssignPermissionsToGroupBody = z.infer<typeof assignPermissionsToGroupSchema.body>;
