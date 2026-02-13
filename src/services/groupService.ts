import groupRepository from "../repositories/groupRepository.ts";
import permissionRepository from "../repositories/permissionRepository.ts";
import { NotFoundError, ConflictError } from "../errors/index.ts";

interface PaginationQuery {
  page?: number;
  limit?: number;
}

const groupService = {
  async getAllGroups(query: PaginationQuery) {
    return groupRepository.findAll({ page: query.page, limit: query.limit });
  },

  async getAllGroupsWithPermissions() {
    return groupRepository.findAllWithPermissions();
  },

  async getGroupById(id: string) {
    const group = await groupRepository.findById(id, { populate: ["permissions"] });
    if (!group) throw new NotFoundError("Group");
    return group;
  },

  async createGroup(data: Record<string, unknown>) {
    const existing = await groupRepository.findBySlug(data.slug as string);
    if (existing) throw new ConflictError("Group with this slug already exists");
    return groupRepository.create(data);
  },

  async updateGroup(id: string, data: Record<string, unknown>) {
    const group = await groupRepository.updateById(id, data);
    if (!group) throw new NotFoundError("Group");
    return group;
  },

  async deleteGroup(id: string) {
    const group = await groupRepository.deleteById(id);
    if (!group) throw new NotFoundError("Group");
    return group;
  },

  async assignPermissions(groupId: string, permissionIds: string[]) {
    const group = await groupRepository.findById(groupId);
    if (!group) throw new NotFoundError("Group");

    for (const pid of permissionIds) {
      const perm = await permissionRepository.findById(pid);
      if (!perm) throw new NotFoundError(`Permission ${pid}`);
    }

    return groupRepository.assignPermissions(groupId, permissionIds);
  },
};

export default groupService;
