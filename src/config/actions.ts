export const ACTIONS = {
  // Users
  USERS_LIST: "users:list",
  USERS_READ: "users:read",
  USERS_CREATE: "users:create",
  USERS_UPDATE: "users:update",
  USERS_DELETE: "users:delete",
  USERS_ASSIGN_ROLES: "users:assign-roles",
  USERS_READ_POLICIES: "users:read-policies",

  // Roles
  ROLES_LIST: "roles:list",
  ROLES_READ: "roles:read",
  ROLES_CREATE: "roles:create",
  ROLES_UPDATE: "roles:update",
  ROLES_DELETE: "roles:delete",
  ROLES_ASSIGN_POLICIES: "roles:assign-policies",

  // Policies
  POLICIES_LIST: "policies:list",
  POLICIES_READ: "policies:read",
  POLICIES_CREATE: "policies:create",
  POLICIES_UPDATE: "policies:update",
  POLICIES_DELETE: "policies:delete",
  POLICIES_SCHEMA: "policies:schema",
} as const;

export type Action = (typeof ACTIONS)[keyof typeof ACTIONS];
