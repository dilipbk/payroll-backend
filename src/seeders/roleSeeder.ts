import Role from "../models/Role.ts";
import logger from "../lib/logger.ts";

export const seedRoles = async (): Promise<void> => {
  const role = await Role.findOneAndUpdate(
    { slug: "admin" },
    {
      $set: {
        name: "Admin",
        slug: "admin",
        description: "System administrator with full access",
        isSystem: true,
      },
    },
    { upsert: true, new: true },
  );

  logger.info(`Role "${role!.name}" seeded`);
};
