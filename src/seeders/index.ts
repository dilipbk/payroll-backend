import "../config/env.ts";
import connectDB from "../config/database.ts";
import logger from "../lib/logger.ts";
import { seedPermissions } from "./permissionSeeder.ts";
import { seedGroups } from "./groupSeeder.ts";
import { seedRoles } from "./roleSeeder.ts";
import { seedUsers } from "./userSeeder.ts";
import mongoose from "mongoose";

const seed = async (): Promise<void> => {
  try {
    await connectDB();
    logger.info("Starting database seeding...");

    await seedPermissions();
    await seedGroups();
    await seedRoles();
    await seedUsers();

    logger.info("Database seeding completed successfully");
  } catch (error) {
    logger.error("Seeding failed:", error);
  } finally {
    await mongoose.connection.close();
    process.exit(0);
  }
};

seed();
