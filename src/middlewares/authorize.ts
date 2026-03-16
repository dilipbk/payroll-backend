import type { Request, Response, NextFunction } from "express";
import { resolveAction } from "../config/actionMap.ts";
import policyCacheService from "../services/policyCacheService.ts";
import Policy from "../models/Policy.ts";
import { evaluate } from "../lib/policyEngine.ts";
import { ForbiddenError } from "../errors/index.ts";
import type { PolicyContext, PolicyCondition, PolicyEffect, CachedPolicy } from "../types/index.ts";

const authorize = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  const resolved = resolveAction(req.method, req.originalUrl);
  if (!resolved) throw new ForbiddenError("Unknown action");

  const { action, params } = resolved;

  const user = req.user!;
  const context: PolicyContext = {
    subject: {
      id: user._id.toString(),
      roles: user.roles.map((r) => r.toString()),
      isActive: user.isActive,
    },
    env: {
      ip: req.ip,
      method: req.method,
      timestamp: new Date().toISOString(),
      params,
    },
  };

  const roleIds = user.roles.map((r) => r.toString());
  if (roleIds.length === 0) throw new ForbiddenError("No roles assigned");

  // Get policies (cache-first)
  const { policies: cached, version } = await policyCacheService.getPolicies(roleIds);
  let policies: CachedPolicy[];

  if (cached) {
    policies = cached;
  } else {
    // Cache miss — query DB: role-specific + global policies
    const dbPolicies = await Policy.find({
      $or: [
        { roles: { $in: roleIds } },
        { isGlobal: true },
      ],
    }).sort({ priority: -1 }).lean();

    policies = dbPolicies.map((p) => ({
      effect: p.effect as PolicyEffect,
      actions: p.actions,
      conditions: p.conditions as PolicyCondition[],
      fields: p.fields,
      priority: p.priority,
    }));

    // Cache for next request (fire-and-forget)
    policyCacheService.setPolicies(roleIds, policies, version).catch(() => {});
  }

  const result = evaluate(policies, action, context);

  if (!result.allowed) {
    throw new ForbiddenError("You do not have permission to perform this action");
  }

  // Attach allowed fields and matched action for downstream use
  req.allowedFields = result.fields;
  req.matchedAction = action;

  next();
};

export default authorize;
