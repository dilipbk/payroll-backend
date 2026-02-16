import mongoose from "mongoose";
import env from "./env.ts";
import logger from "../lib/logger.ts";

const connectDB = async (): Promise<void> => {
  try {
    await mongoose.connect(env.MONGODB_URI, {
      dbName: env.DB_NAME,
      maxPoolSize: env.MONGODB_POOL_SIZE,
      minPoolSize: 5,
    });
    logger.info(`MongoDB connected to ${env.DB_NAME}`);
  } catch (error) {
    logger.error("Database connection failed:", error);
    process.exit(1);
  }
};

export default connectDB;
