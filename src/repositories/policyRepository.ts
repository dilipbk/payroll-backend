import BaseRepository from "./BaseRepository.ts";
import Policy from "../models/Policy.ts";
import type { IPolicy, PolicyDocument } from "../models/Policy.ts";

class PolicyRepository extends BaseRepository<IPolicy> {
  constructor() {
    super(Policy);
  }

  async findBySlug(slug: string): Promise<PolicyDocument | null> {
    return Policy.findOne({ slug }) as Promise<PolicyDocument | null>;
  }

  async findByRoleIds(roleIds: string[]): Promise<PolicyDocument[]> {
    return Policy.find({ roles: { $in: roleIds } }).sort({ priority: -1 }) as Promise<PolicyDocument[]>;
  }

  async assignRoles(policyId: string, roleIds: string[]): Promise<PolicyDocument | null> {
    return Policy.findByIdAndUpdate(policyId, { roles: roleIds }, { new: true }) as Promise<PolicyDocument | null>;
  }
}

export default new PolicyRepository();
