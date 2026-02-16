import Permission from "../models/Permission.ts";
import { permissionDefinitions } from "../config/permissions.ts";
import logger from "../lib/logger.ts";

export const seedPermissions = async (): Promise<void> => {
  const ops = permissionDefinitions.map((perm) => ({
    updateOne: {
      filter: { slug: perm.slug },
      update: { $set: perm },
      upsert: true,
    },
  }));

  const result = await Permission.bulkWrite(ops);
  logger.info(
    `Permissions seeded: ${result.upsertedCount} created, ${result.modifiedCount} updated`,
  );
};
