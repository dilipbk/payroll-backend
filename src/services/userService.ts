import userRepository from "../repositories/userRepository.ts";
import roleRepository from "../repositories/roleRepository.ts";
import { NotFoundError, ConflictError } from "../errors/index.ts";
import permissionCacheService from "./permissionCacheService.ts";
import auditService from "./auditService.ts";
import type { IPermission, PermissionDocument } from "../models/Permission.ts";

interface PaginationQuery {
  page?: number;
  limit?: number;
}

interface PopulatedRole {
  permissions: PermissionDocument[];
  groups: Array<{ permissions: PermissionDocument[] }>;
}

const userService = {
  async getAllUsers(query: PaginationQuery) {
    const { page, limit } = query;
    return userRepository.findAll({
      page,
      limit,
      populate: [{ path: "roles", select: "name slug" }],
    });
  },

  async getUserById(id: string) {
    const user = await userRepository.findById(id, {
      populate: [{ path: "roles", select: "name slug description" }],
    });
    if (!user) throw new NotFoundError("User");
    return user;
  },

  async createUser(userData: Record<string, unknown>, actorId?: string, ip?: string) {
    const existingEmail = await userRepository.findByEmail(userData.email as string);
    if (existingEmail) throw new ConflictError("Email already in use");

    const existingUsername = await userRepository.findOne({ username: userData.username as string });
    if (existingUsername) throw new ConflictError("Username already taken");

    const user = await userRepository.create(userData);

    auditService.log({
      actor: actorId,
      action: "create",
      resource: "user",
      resourceId: user._id.toString(),
      ip,
    });

    return user;
  },

  async updateUser(id: string, updateData: Record<string, unknown>, actorId?: string, ip?: string) {
    const user = await userRepository.updateById(id, updateData);
    if (!user) throw new NotFoundError("User");

    auditService.log({
      actor: actorId,
      action: "update",
      resource: "user",
      resourceId: id,
      changes: updateData,
      ip,
    });

    return user;
  },

  async deleteUser(id: string, actorId?: string, ip?: string) {
    const user = await userRepository.softDeleteById(id);
    if (!user) throw new NotFoundError("User");

    permissionCacheService.invalidate(id).catch(() => {});

    auditService.log({
      actor: actorId,
      action: "delete",
      resource: "user",
      resourceId: id,
      ip,
    });

    return user;
  },

  async assignRoles(userId: string, roleIds: string[], actorId?: string, ip?: string) {
    const user = await userRepository.findById(userId);
    if (!user) throw new NotFoundError("User");

    for (const roleId of roleIds) {
      const role = await roleRepository.findById(roleId);
      if (!role) throw new NotFoundError(`Role ${roleId}`);
    }

    const updated = await userRepository.assignRoles(userId, roleIds);

    permissionCacheService.invalidate(userId).catch(() => {});

    auditService.log({
      actor: actorId,
      action: "assign-roles",
      resource: "user",
      resourceId: userId,
      changes: { roleIds },
      ip,
    });

    return updated;
  },

  async getUserPermissions(userId: string): Promise<IPermission[]> {
    const user = await userRepository.findById(userId, {
      populate: [
        {
          path: "roles",
          populate: [
            { path: "groups", populate: { path: "permissions" } },
            { path: "permissions" },
          ],
        },
      ],
    });
    if (!user) throw new NotFoundError("User");

    const permissionMap = new Map<string, PermissionDocument>();
    const roles = user.roles as unknown as PopulatedRole[];
    for (const role of roles) {
      for (const perm of role.permissions) {
        permissionMap.set(perm._id.toString(), perm);
      }
      for (const group of role.groups) {
        for (const perm of group.permissions) {
          permissionMap.set(perm._id.toString(), perm);
        }
      }
    }

    return [...permissionMap.values()];
  },
};

export default userService;
