import type { Request, Response, NextFunction } from "express";
import { match } from "path-to-regexp";
import { ForbiddenError } from "../errors/index.ts";
import permissionCacheService from "../services/permissionCacheService.ts";
import type { IPermission } from "../models/Permission.ts";

interface PopulatedRole {
  permissions: IPermission[];
  groups: Array<{ permissions: IPermission[] }>;
}

const authorize = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = req.user!;
    const userId = user._id.toString();
    const currentPath = req.originalUrl.split("?")[0];
    const currentMethod = req.method.toUpperCase();

    // Try cache first
    let permissionKeys = await permissionCacheService.get(userId);

    if (!permissionKeys) {
      // Cache miss — populate from DB
      const populatedUser = await user.populate({
        path: "roles",
        populate: [
          { path: "groups", populate: { path: "permissions" } },
          { path: "permissions" },
        ],
      });

      const allPermissions = new Set<string>();
      const roles = populatedUser.roles as unknown as PopulatedRole[];
      for (const role of roles) {
        for (const perm of role.permissions) {
          allPermissions.add(`${perm.method}:${perm.route}`);
        }
        for (const group of role.groups) {
          for (const perm of group.permissions) {
            allPermissions.add(`${perm.method}:${perm.route}`);
          }
        }
      }

      permissionKeys = [...allPermissions];

      // Cache for next request (fire-and-forget)
      permissionCacheService.set(userId, permissionKeys).catch(() => {});
    }

    const hasPermission = permissionKeys.some((permKey) => {
      const [method, route] = permKey.split(":");
      if (method !== currentMethod) return false;

      const routeMatcher = match(route, { decode: decodeURIComponent });
      return routeMatcher(currentPath);
    });

    if (!hasPermission) {
      throw new ForbiddenError("You do not have permission to access this resource");
    }

    next();
  } catch (error) {
    next(error);
  }
};

export default authorize;
