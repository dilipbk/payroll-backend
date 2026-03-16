import policyRepository from "../repositories/policyRepository.ts";
import userRepository from "../repositories/userRepository.ts";
import { NotFoundError, ConflictError, AppError } from "../errors/index.ts";
import policyCacheService from "./policyCacheService.ts";
import auditService from "./auditService.ts";
import Policy from "../models/Policy.ts";
import { evaluate } from "../lib/policyEngine.ts";
import { ACTIONS } from "../config/actions.ts";
import { CONTEXT_ATTRIBUTES, OPERATORS, CONDITION_PRESETS, expandPresets } from "../config/policySchema.ts";
import type { PolicyContext, PolicyCondition, PolicyEffect, PolicyEvalResult, CachedPolicy } from "../types/index.ts";

interface PaginationQuery {
  page?: number;
  limit?: number;
}

const policyService = {
  getSchema() {
    return {
      actions: Object.values(ACTIONS),
      attributes: CONTEXT_ATTRIBUTES,
      operators: OPERATORS,
      presets: CONDITION_PRESETS,
    };
  },

  async getAllPolicies(query: PaginationQuery) {
    return policyRepository.findAll({
      page: query.page,
      limit: query.limit,
      populate: [{ path: "roles", select: "name slug" }],
    });
  },

  async getPolicyById(id: string) {
    const policy = await policyRepository.findById(id, {
      populate: [{ path: "roles", select: "name slug" }],
    });
    if (!policy) throw new NotFoundError("Policy");
    return policy;
  },

  async createPolicy(data: Record<string, unknown>, actorId?: string, ip?: string) {
    if (Array.isArray(data.conditionPresets) && data.conditionPresets.length > 0) {
      const expanded = expandPresets(data.conditionPresets as string[]);
      const explicit = (data.conditions as PolicyCondition[]) || [];
      data.conditions = [...explicit, ...expanded];
      delete data.conditionPresets;
    }

    const existing = await policyRepository.findBySlug(data.slug as string);
    if (existing) throw new ConflictError("Policy with this slug already exists");

    const policy = await policyRepository.create(data);

    policyCacheService.incrementVersion().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "create",
      resource: "policy",
      resourceId: policy._id.toString(),
      ip,
    });

    return policy;
  },

  async updatePolicy(id: string, data: Record<string, unknown>, actorId?: string, ip?: string) {
    if (Array.isArray(data.conditionPresets) && data.conditionPresets.length > 0) {
      const expanded = expandPresets(data.conditionPresets as string[]);
      const explicit = (data.conditions as PolicyCondition[]) || [];
      data.conditions = [...explicit, ...expanded];
      delete data.conditionPresets;
    }

    const existing = await policyRepository.findById(id);
    if (!existing) throw new NotFoundError("Policy");
    if (existing.isSystem) throw new AppError("Cannot modify a system policy", 403);

    const policy = await policyRepository.updateById(id, data);

    policyCacheService.incrementVersion().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "update",
      resource: "policy",
      resourceId: id,
      changes: data,
      ip,
    });

    return policy;
  },

  async deletePolicy(id: string, actorId?: string, ip?: string) {
    const policy = await policyRepository.findById(id);
    if (!policy) throw new NotFoundError("Policy");
    if (policy.isSystem) throw new AppError("Cannot delete a system policy", 403);

    await policyRepository.softDeleteById(id);

    policyCacheService.incrementVersion().catch(() => {});

    auditService.log({
      actor: actorId,
      action: "delete",
      resource: "policy",
      resourceId: id,
      ip,
    });

    return policy;
  },

  async can(userId: string, action: string, resourceContext?: Record<string, unknown>): Promise<PolicyEvalResult> {
    const user = await userRepository.findById(userId);
    if (!user) throw new NotFoundError("User");

    const roleIds = user.roles.map((r) => r.toString());
    if (roleIds.length === 0) return { allowed: false, fields: null };

    const { policies: cached, version } = await policyCacheService.getPolicies(roleIds);
    let policies: CachedPolicy[];

    if (cached) {
      policies = cached;
    } else {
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

      policyCacheService.setPolicies(roleIds, policies, version).catch(() => {});
    }

    const context: PolicyContext = {
      subject: {
        id: user._id.toString(),
        roles: roleIds,
        isActive: user.isActive,
      },
      resource: resourceContext,
      env: {
        timestamp: new Date().toISOString(),
      },
    };

    return evaluate(policies, action, context);
  },
};

export default policyService;
