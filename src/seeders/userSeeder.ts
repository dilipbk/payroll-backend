import User from "../models/User.ts";
import Role from "../models/Role.ts";
import env from "../config/env.ts";
import logger from "../lib/logger.ts";

export const seedUsers = async (): Promise<void> => {
  const adminRole = await Role.findOne({ slug: "admin" });
  const password: string = env.ADMIN_DEFAULT_PASSWORD || "Admin@123456";

  const existingAdmin = await User.findOne({ username: "admin" });

  if (!existingAdmin) {
    const admin = await User.create({
      firstName: "System",
      lastName: "Admin",
      username: "admin",
      email: "admin@payroll.local",
      password,
      contactNo: "0000000000",
      roles: adminRole ? [adminRole._id] : [],
      isActive: true,
      emailVerifiedAt: new Date(),
    });
    logger.info(`Admin user created: ${admin.username}`);
  } else {
    if (adminRole && !existingAdmin.roles.some((r) => r.toString() === adminRole._id.toString())) {
      existingAdmin.roles = [adminRole._id];
      await existingAdmin.save();
    }
    logger.info("Admin user already exists, skipped creation");
  }
};
