import type { PermissionDefinition } from "../types/index.ts";

export const permissionDefinitions: PermissionDefinition[] = [
  // Users
  { slug: "list-users", name: "List Users", route: "/api/v1/users", method: "GET", description: "List all users" },
  { slug: "get-user", name: "Get User", route: "/api/v1/users/:id", method: "GET", description: "Get user detail" },
  { slug: "create-user", name: "Create User", route: "/api/v1/users", method: "POST", description: "Create a user" },
  { slug: "update-user", name: "Update User", route: "/api/v1/users/:id", method: "PATCH", description: "Update a user" },
  { slug: "delete-user", name: "Delete User", route: "/api/v1/users/:id", method: "DELETE", description: "Delete a user" },
  { slug: "assign-user-roles", name: "Assign User Roles", route: "/api/v1/users/:id/assign-roles", method: "PATCH", description: "Assign roles to a user" },
  { slug: "get-user-permissions", name: "Get User Permissions", route: "/api/v1/users/:id/permissions", method: "GET", description: "Get user permissions" },

  // Roles
  { slug: "list-roles", name: "List Roles", route: "/api/v1/roles", method: "GET", description: "List all roles" },
  { slug: "get-role", name: "Get Role", route: "/api/v1/roles/:id", method: "GET", description: "Get role detail" },
  { slug: "create-role", name: "Create Role", route: "/api/v1/roles", method: "POST", description: "Create a role" },
  { slug: "update-role", name: "Update Role", route: "/api/v1/roles/:id", method: "PATCH", description: "Update a role" },
  { slug: "delete-role", name: "Delete Role", route: "/api/v1/roles/:id", method: "DELETE", description: "Delete a role" },
  { slug: "assign-role-groups", name: "Assign Role Groups", route: "/api/v1/roles/:id/assign-groups", method: "PATCH", description: "Assign groups to role" },
  { slug: "assign-role-permissions", name: "Assign Role Permissions", route: "/api/v1/roles/:id/assign-permissions", method: "PATCH", description: "Assign permissions to role" },

  // Permissions
  { slug: "list-permissions", name: "List Permissions", route: "/api/v1/permissions", method: "GET", description: "List all permissions" },
  { slug: "get-permission", name: "Get Permission", route: "/api/v1/permissions/:id", method: "GET", description: "Get permission detail" },

  // Groups
  { slug: "list-groups", name: "List Groups", route: "/api/v1/groups", method: "GET", description: "List all groups" },
  { slug: "get-groups-with-permissions", name: "Get Groups With Permissions", route: "/api/v1/groups/with-permissions", method: "GET", description: "List groups with their permissions" },
  { slug: "get-group", name: "Get Group", route: "/api/v1/groups/:id", method: "GET", description: "Get group detail" },
  { slug: "create-group", name: "Create Group", route: "/api/v1/groups", method: "POST", description: "Create a group" },
  { slug: "update-group", name: "Update Group", route: "/api/v1/groups/:id", method: "PATCH", description: "Update a group" },
  { slug: "delete-group", name: "Delete Group", route: "/api/v1/groups/:id", method: "DELETE", description: "Delete a group" },
  { slug: "assign-group-permissions", name: "Assign Group Permissions", route: "/api/v1/groups/:id/assign-permissions", method: "POST", description: "Assign permissions to group" },
];
