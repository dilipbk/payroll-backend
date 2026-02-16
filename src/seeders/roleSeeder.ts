import Role from "../models/Role.ts";
import Group from "../models/Group.ts";
import logger from "../lib/logger.ts";

export const seedRoles = async (): Promise<void> => {
  const fullAccessGroup = await Group.findOne({ slug: "full-access" });

  const role = await Role.findOneAndUpdate(
    { slug: "admin" },
    {
      $set: {
        name: "Admin",
        slug: "admin",
        description: "System administrator with full access",
        groups: fullAccessGroup ? [fullAccessGroup._id] : [],
        isSystem: true,
      },
    },
    { upsert: true, new: true },
  );

  logger.info(`Role "${role!.name}" seeded`);
};
