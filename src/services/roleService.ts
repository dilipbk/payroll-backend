import roleRepository from "../repositories/roleRepository.ts";
import groupRepository from "../repositories/groupRepository.ts";
import permissionRepository from "../repositories/permissionRepository.ts";
import { NotFoundError, ConflictError, AppError } from "../errors/index.ts";
import permissionCacheService from "./permissionCacheService.ts";
import auditService from "./auditService.ts";

interface PaginationQuery {
  page?: number;
  limit?: number;
}

const roleService = {
  async getAllRoles(query: PaginationQuery) {
    return roleRepository.findAll({ page: query.page, limit: query.limit });
  },

  async getRoleById(id: string) {
    const role = await roleRepository.findByIdWithGroupsAndPermissions(id);
    if (!role) throw new NotFoundError("Role");
    return role;
  },

  async getRoleBySlug(slug: string) {
    const role = await roleRepository.findBySlug(slug);
    if (!role) throw new NotFoundError("Role");
    return role;
  },

  async createRole(data: Record<string, unknown>, actorId?: string, ip?: string) {
    const existing = await roleRepository.findBySlug(data.slug as string);
    if (existing) throw new ConflictError("Role with this slug already exists");

    const role = await roleRepository.create(data);

    auditService.log({
      actor: actorId,
      action: "create",
      resource: "role",
      resourceId: role._id.toString(),
      ip,
    });

    return role;
  },

  async updateRole(id: string, data: Record<string, unknown>, actorId?: string, ip?: string) {
    const role = await roleRepository.updateById(id, data);
    if (!role) throw new NotFoundError("Role");

    permissionCacheService.invalidateAll().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "update",
      resource: "role",
      resourceId: id,
      changes: data,
      ip,
    });

    return role;
  },

  async deleteRole(id: string, actorId?: string, ip?: string) {
    const role = await roleRepository.findById(id);
    if (!role) throw new NotFoundError("Role");
    if (role.isSystem) throw new AppError("Cannot delete a system role", 403);

    await roleRepository.softDeleteById(id);

    permissionCacheService.invalidateAll().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "delete",
      resource: "role",
      resourceId: id,
      ip,
    });

    return role;
  },

  async assignGroups(roleId: string, groupIds: string[], actorId?: string, ip?: string) {
    const role = await roleRepository.findById(roleId);
    if (!role) throw new NotFoundError("Role");

    for (const gid of groupIds) {
      const group = await groupRepository.findById(gid);
      if (!group) throw new NotFoundError(`Group ${gid}`);
    }

    const updated = await roleRepository.assignGroups(roleId, groupIds);

    permissionCacheService.invalidateAll().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "assign-groups",
      resource: "role",
      resourceId: roleId,
      changes: { groupIds },
      ip,
    });

    return updated;
  },

  async assignPermissions(roleId: string, permissionIds: string[], actorId?: string, ip?: string) {
    const role = await roleRepository.findById(roleId);
    if (!role) throw new NotFoundError("Role");

    for (const pid of permissionIds) {
      const perm = await permissionRepository.findById(pid);
      if (!perm) throw new NotFoundError(`Permission ${pid}`);
    }

    const updated = await roleRepository.assignPermissions(roleId, permissionIds);

    permissionCacheService.invalidateAll().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "assign-permissions",
      resource: "role",
      resourceId: roleId,
      changes: { permissionIds },
      ip,
    });

    return updated;
  },
};

export default roleService;
