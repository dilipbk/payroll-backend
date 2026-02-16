import BaseRepository from "./BaseRepository.ts";
import Group from "../models/Group.ts";
import type { IGroup, GroupDocument } from "../models/Group.ts";

class GroupRepository extends BaseRepository<IGroup> {
  constructor() {
    super(Group);
  }

  async findBySlug(slug: string): Promise<GroupDocument | null> {
    return Group.findOne({ slug }) as Promise<GroupDocument | null>;
  }

  async findAllWithPermissions(filter: Record<string, unknown> = {}): Promise<GroupDocument[]> {
    return Group.find(filter).populate("permissions") as Promise<GroupDocument[]>;
  }

  async assignPermissions(groupId: string, permissionIds: string[]): Promise<GroupDocument | null> {
    return Group.findByIdAndUpdate(
      groupId,
      { permissions: permissionIds },
      { new: true },
    ).populate("permissions") as Promise<GroupDocument | null>;
  }
}

export default new GroupRepository();
