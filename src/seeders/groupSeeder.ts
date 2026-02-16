import Group from "../models/Group.ts";
import Permission from "../models/Permission.ts";
import logger from "../lib/logger.ts";

export const seedGroups = async (): Promise<void> => {
  const groupName = "Full Access";
  const slug = "full-access";

  const allPermissions = await Permission.find({});
  const permissionIds = allPermissions.map((p) => p._id);

  const group = await Group.findOneAndUpdate(
    { slug },
    {
      $set: {
        name: groupName,
        slug,
        description: "Full access to all resources",
        permissions: permissionIds,
      },
    },
    { upsert: true, new: true },
  );

  logger.info(`Group "${group!.name}" seeded with ${permissionIds.length} permissions`);
};
