import { match } from "path-to-regexp";
import { ACTIONS } from "./actions.ts";
import type { Action } from "./actions.ts";

interface ActionMapEntry {
  method: string;
  matcher: ReturnType<typeof match>;
  action: Action;
}

const routes: Array<{ method: string; path: string; action: Action }> = [
  // Users
  { method: "GET",    path: "/api/v1/users",                     action: ACTIONS.USERS_LIST },
  { method: "GET",    path: "/api/v1/users/:id",                 action: ACTIONS.USERS_READ },
  { method: "POST",   path: "/api/v1/users",                     action: ACTIONS.USERS_CREATE },
  { method: "PATCH",  path: "/api/v1/users/:id",                 action: ACTIONS.USERS_UPDATE },
  { method: "DELETE", path: "/api/v1/users/:id",                 action: ACTIONS.USERS_DELETE },
  { method: "PATCH",  path: "/api/v1/users/:id/assign-roles",    action: ACTIONS.USERS_ASSIGN_ROLES },
  { method: "GET",    path: "/api/v1/users/:id/policies",        action: ACTIONS.USERS_READ_POLICIES },

  // Roles
  { method: "GET",    path: "/api/v1/roles",                     action: ACTIONS.ROLES_LIST },
  { method: "GET",    path: "/api/v1/roles/:id",                 action: ACTIONS.ROLES_READ },
  { method: "POST",   path: "/api/v1/roles",                     action: ACTIONS.ROLES_CREATE },
  { method: "PATCH",  path: "/api/v1/roles/:id",                 action: ACTIONS.ROLES_UPDATE },
  { method: "DELETE", path: "/api/v1/roles/:id",                 action: ACTIONS.ROLES_DELETE },
  { method: "PATCH",  path: "/api/v1/roles/:id/assign-policies", action: ACTIONS.ROLES_ASSIGN_POLICIES },

  // Policies
  { method: "GET",    path: "/api/v1/policies",                  action: ACTIONS.POLICIES_LIST },
  { method: "GET",    path: "/api/v1/policies/schema",           action: ACTIONS.POLICIES_SCHEMA },
  { method: "GET",    path: "/api/v1/policies/:id",              action: ACTIONS.POLICIES_READ },
  { method: "POST",   path: "/api/v1/policies",                  action: ACTIONS.POLICIES_CREATE },
  { method: "PATCH",  path: "/api/v1/policies/:id",              action: ACTIONS.POLICIES_UPDATE },
  { method: "DELETE", path: "/api/v1/policies/:id",              action: ACTIONS.POLICIES_DELETE },
];

const compiled: ActionMapEntry[] = routes.map((r) => ({
  method: r.method,
  matcher: match(r.path, { decode: decodeURIComponent }),
  action: r.action,
}));

export function resolveAction(method: string, path: string): { action: Action; params: Record<string, string> } | null {
  const upperMethod = method.toUpperCase();
  const cleanPath = path.split("?")[0];
  for (const entry of compiled) {
    if (entry.method !== upperMethod) continue;
    const result = entry.matcher(cleanPath);
    if (result) {
      return { action: entry.action, params: result.params as Record<string, string> };
    }
  }
  return null;
}
