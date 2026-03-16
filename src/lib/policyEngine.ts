import type { PolicyCondition, PolicyContext, PolicyEvalResult, PolicyEffect } from "../types/index.ts";

interface EvaluablePolicy {
  effect: PolicyEffect;
  actions: string[];
  conditions: PolicyCondition[];
  fields: string[] | null;
  priority: number;
}

function resolveAttribute(path: string, context: PolicyContext): unknown {
  const parts = path.split(".");
  const root = parts[0] as keyof PolicyContext;
  const obj = context[root];
  if (obj === undefined) return undefined;

  let current: unknown = obj;
  for (let i = 1; i < parts.length; i++) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[parts[i]];
  }
  return current;
}

function resolveValue(value: unknown, context: PolicyContext): unknown {
  if (typeof value === "string" && value.startsWith("$")) {
    return resolveAttribute(value.slice(1), context);
  }
  return value;
}

function evaluateCondition(condition: PolicyCondition, context: PolicyContext): boolean {
  const actual = resolveAttribute(condition.attribute, context);
  const expected = resolveValue(condition.value, context);

  switch (condition.operator) {
    case "$eq":
      return actual === expected;

    case "$ne":
      return actual !== expected;

    case "$gt":
      return typeof actual === "number" && typeof expected === "number" && actual > expected;

    case "$gte":
      return typeof actual === "number" && typeof expected === "number" && actual >= expected;

    case "$lt":
      return typeof actual === "number" && typeof expected === "number" && actual < expected;

    case "$lte":
      return typeof actual === "number" && typeof expected === "number" && actual <= expected;

    case "$in":
      return Array.isArray(expected) && expected.includes(actual);

    case "$nin":
      return Array.isArray(expected) && !expected.includes(actual);

    case "$exists":
      return expected ? actual !== undefined && actual !== null : actual === undefined || actual === null;

    case "$regex":
      if (typeof actual !== "string" || typeof expected !== "string") return false;
      try {
        return new RegExp(expected).test(actual);
      } catch {
        return false;
      }

    default:
      return false;
  }
}

function matchesAction(action: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    if (pattern === "*") return true;
    if (pattern === action) return true;

    // Wildcard matching: "users:*" or "*:read"
    if (pattern.includes("*")) {
      const regex = new RegExp("^" + pattern.replace(/\*/g, "[^:]*") + "$");
      if (regex.test(action)) return true;
    }
  }
  return false;
}

export function evaluate(
  policies: EvaluablePolicy[],
  action: string,
  context: PolicyContext,
): PolicyEvalResult {
  // Sort by priority descending (highest first)
  const sorted = [...policies].sort((a, b) => b.priority - a.priority);

  const allowedPolicies: EvaluablePolicy[] = [];

  for (const policy of sorted) {
    if (!matchesAction(action, policy.actions)) continue;

    // All conditions must pass (AND logic)
    const conditionsMet = policy.conditions.length === 0 ||
      policy.conditions.every((c) => evaluateCondition(c as PolicyCondition, context));

    if (!conditionsMet) continue;

    // Deny overrides: immediate rejection
    if (policy.effect === "deny") {
      return { allowed: false, fields: null };
    }

    if (policy.effect === "allow") {
      allowedPolicies.push(policy);
    }
  }

  // Implicit deny: no matching allow policies
  if (allowedPolicies.length === 0) {
    return { allowed: false, fields: null };
  }

  // Merge fields from all matching allow policies
  let mergedFields: string[] | null = null;
  const fieldSet = new Set<string>();
  let hasUnrestricted = false;

  for (const policy of allowedPolicies) {
    if (policy.fields === null) {
      hasUnrestricted = true;
      break;
    }
    for (const field of policy.fields) {
      fieldSet.add(field);
    }
  }

  if (!hasUnrestricted && fieldSet.size > 0) {
    mergedFields = [...fieldSet];
  }

  return { allowed: true, fields: mergedFields };
}
