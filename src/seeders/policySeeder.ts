import mongoose from "mongoose";
import Policy from "../models/Policy.ts";
import type { IPolicy } from "../models/Policy.ts";
import Role from "../models/Role.ts";
import logger from "../lib/logger.ts";

export const seedPolicies = async (): Promise<void> => {
  const adminRole = await Role.findOne({ slug: "admin" });

  const policies: Partial<IPolicy>[] = [
    {
      slug: "superadmin-full-access",
      name: "Superadmin Full Access",
      description: "Grants full access to all resources and actions",
      effect: "allow",
      actions: ["*"],
      conditions: [],
      fields: null,
      priority: 1000,
      isSystem: true,
      isGlobal: false,
      roles: adminRole ? [adminRole._id as mongoose.Types.ObjectId] : [],
    },
    {
      slug: "self-profile-read",
      name: "Self Profile Read",
      description: "Allows users to read their own profile and policies",
      effect: "allow",
      actions: ["users:read", "users:read-policies"],
      conditions: [{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }],
      fields: null,
      priority: 100,
      isSystem: true,
      isGlobal: true,
      roles: [],
    },
    {
      slug: "self-profile-update",
      name: "Self Profile Update",
      description: "Allows users to update their own profile (limited fields)",
      effect: "allow",
      actions: ["users:update"],
      conditions: [{ attribute: "env.params.id", operator: "$eq", value: "$subject.id" }],
      fields: ["firstName", "lastName", "email", "contactNo"],
      priority: 100,
      isSystem: true,
      isGlobal: true,
      roles: [],
    },
    {
      slug: "deny-inactive-users",
      name: "Deny Inactive Users",
      description: "Denies all actions for inactive users",
      effect: "deny",
      actions: ["*"],
      conditions: [{ attribute: "subject.isActive", operator: "$eq", value: false }],
      fields: null,
      priority: 9999,
      isSystem: true,
      isGlobal: true,
      roles: [],
    },
  ];

  const ops = policies.map((policy) => ({
    updateOne: {
      filter: { slug: policy.slug },
      update: { $set: policy },
      upsert: true,
    },
  }));

  const result = await Policy.bulkWrite(ops);
  logger.info(
    `Policies seeded: ${result.upsertedCount} created, ${result.modifiedCount} updated`,
  );
};
