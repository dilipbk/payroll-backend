import type { ZodType } from "zod";

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface ValidationSchema {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

// ABAC types
export type PolicyEffect = "allow" | "deny";

export type ConditionOperator = "$eq" | "$ne" | "$gt" | "$gte" | "$lt" | "$lte" | "$in" | "$nin" | "$exists" | "$regex";

export interface PolicyCondition {
  attribute: string;
  operator: ConditionOperator;
  value: unknown;
}

export interface EvaluatedPolicy {
  effect: PolicyEffect;
  fields: string[] | null;
  priority: number;
}

export interface PolicyEvalResult {
  allowed: boolean;
  fields: string[] | null;
}

export interface PolicyContext {
  subject: Record<string, unknown>;
  resource?: Record<string, unknown>;
  env: Record<string, unknown>;
}

export interface CachedPolicy {
  effect: PolicyEffect;
  actions: string[];
  conditions: PolicyCondition[];
  fields: string[] | null;
  priority: number;
}
