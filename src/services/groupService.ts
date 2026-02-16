import groupRepository from "../repositories/groupRepository.ts";
import permissionRepository from "../repositories/permissionRepository.ts";
import { NotFoundError, ConflictError } from "../errors/index.ts";
import permissionCacheService from "./permissionCacheService.ts";
import auditService from "./auditService.ts";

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

  async createGroup(data: Record<string, unknown>, actorId?: string, ip?: string) {
    const existing = await groupRepository.findBySlug(data.slug as string);
    if (existing) throw new ConflictError("Group with this slug already exists");

    const group = await groupRepository.create(data);

    auditService.log({
      actor: actorId,
      action: "create",
      resource: "group",
      resourceId: group._id.toString(),
      ip,
    });

    return group;
  },

  async updateGroup(id: string, data: Record<string, unknown>, actorId?: string, ip?: string) {
    const group = await groupRepository.updateById(id, data);
    if (!group) throw new NotFoundError("Group");

    permissionCacheService.invalidateAll().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "update",
      resource: "group",
      resourceId: id,
      changes: data,
      ip,
    });

    return group;
  },

  async deleteGroup(id: string, actorId?: string, ip?: string) {
    const group = await groupRepository.softDeleteById(id);
    if (!group) throw new NotFoundError("Group");

    permissionCacheService.invalidateAll().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "delete",
      resource: "group",
      resourceId: id,
      ip,
    });

    return group;
  },

  async assignPermissions(groupId: string, permissionIds: string[], actorId?: string, ip?: string) {
    const group = await groupRepository.findById(groupId);
    if (!group) throw new NotFoundError("Group");

    for (const pid of permissionIds) {
      const perm = await permissionRepository.findById(pid);
      if (!perm) throw new NotFoundError(`Permission ${pid}`);
    }

    const updated = await groupRepository.assignPermissions(groupId, permissionIds);

    permissionCacheService.invalidateAll().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "assign-permissions",
      resource: "group",
      resourceId: groupId,
      changes: { permissionIds },
      ip,
    });

    return updated;
  },
};

export default groupService;
