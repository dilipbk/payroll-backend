import roleRepository from "../repositories/roleRepository.ts";
import policyRepository from "../repositories/policyRepository.ts";
import { NotFoundError, ConflictError, AppError } from "../errors/index.ts";
import policyCacheService from "./policyCacheService.ts";
import auditService from "./auditService.ts";
import Policy from "../models/Policy.ts";

interface PaginationQuery {
  page?: number;
  limit?: number;
}

const roleService = {
  async getAllRoles(query: PaginationQuery) {
    return roleRepository.findAll({ page: query.page, limit: query.limit });
  },

  async getRoleById(id: string) {
    const role = await roleRepository.findById(id);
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

    policyCacheService.incrementVersion().catch(() => {});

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

    policyCacheService.incrementVersion().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "delete",
      resource: "role",
      resourceId: id,
      ip,
    });

    return role;
  },

  async assignPolicies(roleId: string, policyIds: string[], actorId?: string, ip?: string) {
    const role = await roleRepository.findById(roleId);
    if (!role) throw new NotFoundError("Role");

    for (const pid of policyIds) {
      const policy = await policyRepository.findById(pid);
      if (!policy) throw new NotFoundError(`Policy ${pid}`);
    }

    // Update each policy to include this roleId in its roles array
    await Policy.updateMany(
      { _id: { $in: policyIds } },
      { $addToSet: { roles: roleId } },
    );

    policyCacheService.incrementVersion().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "assign-policies",
      resource: "role",
      resourceId: roleId,
      changes: { policyIds },
      ip,
    });

    // Return the role with its policies
    const policies = await policyRepository.findByRoleIds([roleId]);
    return { ...role.toJSON(), policies };
  },
};

export default roleService;
