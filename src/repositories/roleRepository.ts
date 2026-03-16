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
}

export default new RoleRepository();
