import BaseRepository from "./BaseRepository.ts";
import Permission from "../models/Permission.ts";
import type { IPermission, PermissionDocument } from "../models/Permission.ts";

class PermissionRepository extends BaseRepository<IPermission> {
  constructor() {
    super(Permission);
  }

  async findBySlug(slug: string): Promise<PermissionDocument | null> {
    return Permission.findOne({ slug }) as Promise<PermissionDocument | null>;
  }

  async findByRouteAndMethod(route: string, method: string): Promise<PermissionDocument | null> {
    return Permission.findOne({ route, method: method.toUpperCase() }) as Promise<PermissionDocument | null>;
  }
}

export default new PermissionRepository();
