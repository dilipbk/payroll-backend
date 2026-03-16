import { z } from "zod";
import { objectId, idParam, paginationQuery } from "./common.ts";

const conditionSchema = z.object({
  attribute: z.string().min(1),
  operator: z.enum(["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$in", "$nin", "$exists", "$regex"]),
  value: z.unknown(),
});

export const createPolicySchema = {
  body: z.object({
    name: z.string().min(1).max(200),
    slug: z.string().min(1).max(200).regex(/^[a-z0-9-]+$/),
    description: z.string().max(500).optional(),
    effect: z.enum(["allow", "deny"]),
    actions: z.array(z.string().min(1)).min(1),
    conditions: z.array(conditionSchema).optional().default([]),
    conditionPresets: z.array(z.string().min(1)).optional().default([]),
    fields: z.array(z.string().min(1)).nullable().optional().default(null),
    roles: z.array(objectId).optional().default([]),
    priority: z.number().int().min(0).optional().default(0),
    isGlobal: z.boolean().optional().default(false),
  }),
} as const;

export const updatePolicySchema = {
  params: idParam,
  body: z.object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(500).optional(),
    effect: z.enum(["allow", "deny"]).optional(),
    actions: z.array(z.string().min(1)).min(1).optional(),
    conditions: z.array(conditionSchema).optional(),
    conditionPresets: z.array(z.string().min(1)).optional(),
    fields: z.array(z.string().min(1)).nullable().optional(),
    roles: z.array(objectId).optional(),
    priority: z.number().int().min(0).optional(),
    isGlobal: z.boolean().optional(),
  }),
} as const;

export const getPolicySchema = { params: idParam } as const;
export const listPoliciesSchema = { query: paginationQuery } as const;

export type CreatePolicyBody = z.infer<typeof createPolicySchema.body>;
export type UpdatePolicyBody = z.infer<typeof updatePolicySchema.body>;
