import roleRepository from "../repositories/roleRepository.ts";
import groupRepository from "../repositories/groupRepository.ts";
import permissionRepository from "../repositories/permissionRepository.ts";
import { NotFoundError, ConflictError, AppError } from "../errors/index.ts";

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

  async createRole(data: Record<string, unknown>) {
    const existing = await roleRepository.findBySlug(data.slug as string);
    if (existing) throw new ConflictError("Role with this slug already exists");
    return roleRepository.create(data);
  },

  async updateRole(id: string, data: Record<string, unknown>) {
    const role = await roleRepository.updateById(id, data);
    if (!role) throw new NotFoundError("Role");
    return role;
  },

  async deleteRole(id: string) {
    const role = await roleRepository.findById(id);
    if (!role) throw new NotFoundError("Role");
    if (role.isSystem) throw new AppError("Cannot delete a system role", 403);
    return roleRepository.deleteById(id);
  },

  async assignGroups(roleId: string, groupIds: string[]) {
    const role = await roleRepository.findById(roleId);
    if (!role) throw new NotFoundError("Role");

    for (const gid of groupIds) {
      const group = await groupRepository.findById(gid);
      if (!group) throw new NotFoundError(`Group ${gid}`);
    }

    return roleRepository.assignGroups(roleId, groupIds);
  },

  async assignPermissions(roleId: string, permissionIds: string[]) {
    const role = await roleRepository.findById(roleId);
    if (!role) throw new NotFoundError("Role");

    for (const pid of permissionIds) {
      const perm = await permissionRepository.findById(pid);
      if (!perm) throw new NotFoundError(`Permission ${pid}`);
    }

    return roleRepository.assignPermissions(roleId, permissionIds);
  },
};

export default roleService;
