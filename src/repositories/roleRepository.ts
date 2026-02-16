import BaseRepository from "./BaseRepository.ts";
import Role from "../models/Role.ts";
import type { IRole, RoleDocument } from "../models/Role.ts";

class RoleRepository extends BaseRepository<IRole> {
  constructor() {
    super(Role);
  }

  async findBySlug(slug: string): Promise<RoleDocument | null> {
    return Role.findOne({ slug }) as Promise<RoleDocument | null>;
  }

  async findByIdWithGroupsAndPermissions(id: string): Promise<RoleDocument | null> {
    return Role.findById(id)
      .populate({ path: "groups", populate: { path: "permissions" } })
      .populate("permissions") as Promise<RoleDocument | null>;
  }

  async assignGroups(roleId: string, groupIds: string[]): Promise<RoleDocument | null> {
    return Role.findByIdAndUpdate(roleId, { groups: groupIds }, { new: true }).populate("groups") as Promise<RoleDocument | null>;
  }

  async assignPermissions(roleId: string, permissionIds: string[]): Promise<RoleDocument | null> {
    return Role.findByIdAndUpdate(
      roleId,
      { permissions: permissionIds },
      { new: true },
    ).populate("permissions") as Promise<RoleDocument | null>;
  }
}

export default new RoleRepository();
