import { ValidationError } from "../errors/index.ts";
import type { PolicyCondition } from "../types/index.ts";

export const CONTEXT_ATTRIBUTES = [
  // Subject (user) attributes
  { path: "subject.id", type: "string", description: "Authenticated user's ID", category: "subject" },
  { path: "subject.roles", type: "string[]", description: "User's role IDs", category: "subject" },
  { path: "subject.isActive", type: "boolean", description: "Whether the user account is active", category: "subject" },

  // Environment (request) attributes
  { path: "env.ip", type: "string", description: "Client IP address", category: "env" },
  { path: "env.method", type: "string", description: "HTTP method (GET, POST, PATCH, DELETE)", category: "env" },
  { path: "env.timestamp", type: "string", description: "Request timestamp (ISO 8601)", category: "env" },
  { path: "env.params.id", type: "string", description: "Route parameter :id (target resource ID)", category: "env" },

  // Resource attributes (available only in service-layer checks via policyService.can())
  { path: "resource.ownerId", type: "string", description: "Owner ID of the target resource", category: "resource" },
] as const;

export const OPERATORS = [
  { key: "$eq", description: "Equals", valueType: "any" },
  { key: "$ne", description: "Not equals", valueType: "any" },
  { key: "$gt", description: "Greater than", valueType: "number" },
  { key: "$gte", description: "Greater than or equal", valueType: "number" },
  { key: "$lt", description: "Less than", valueType: "number" },
  { key: "$lte", description: "Less than or equal", valueType: "number" },
  { key: "$in", description: "Is in array", valueType: "array" },
  { key: "$nin", description: "Is not in array", valueType: "array" },
  { key: "$exists", description: "Field exists (value: true) or not (value: false)", valueType: "boolean" },
  { key: "$regex", description: "Matches regex pattern", valueType: "string" },
] as const;

export const CONDITION_PRESETS = {
  "self-only": {
    name: "Self Only",
    description: "Only allows access when the target resource ID matches the authenticated user's ID",
    conditions: [
      { attribute: "env.params.id", operator: "$eq" as const, value: "$subject.id" },
    ],
  },
  "active-users-only": {
    name: "Active Users Only",
    description: "Denies access for inactive user accounts",
    conditions: [
      { attribute: "subject.isActive", operator: "$eq" as const, value: false },
    ],
  },
  "own-resource": {
    name: "Own Resource",
    description: "Only allows access when the resource's owner matches the authenticated user (requires resource context)",
    conditions: [
      { attribute: "resource.ownerId", operator: "$eq" as const, value: "$subject.id" },
    ],
  },
} as const;

export type PresetKey = keyof typeof CONDITION_PRESETS;

export function expandPresets(presetKeys: string[]): PolicyCondition[] {
  const conditions: PolicyCondition[] = [];
  for (const key of presetKeys) {
    const preset = CONDITION_PRESETS[key as PresetKey];
    if (!preset) throw new ValidationError(`Unknown condition preset: "${key}"`);
    conditions.push(...(preset.conditions as unknown as PolicyCondition[]));
  }
  return conditions;
}
