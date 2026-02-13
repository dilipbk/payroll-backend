import permissionRepository from "../repositories/permissionRepository.ts";
import { NotFoundError } from "../errors/index.ts";

interface PaginationQuery {
  page?: number;
  limit?: number;
}

const permissionService = {
  async getAllPermissions(query: PaginationQuery) {
    return permissionRepository.findAll({ page: query.page, limit: query.limit });
  },

  async getPermissionById(id: string) {
    const perm = await permissionRepository.findById(id);
    if (!perm) throw new NotFoundError("Permission");
    return perm;
  },
};

export default permissionService;
