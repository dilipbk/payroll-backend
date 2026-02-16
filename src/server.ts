import env from "./config/env.ts";
import app from "./app.ts";
import connectDB from "./config/database.ts";
import { disconnectRedis } from "./config/redis.ts";
import logger from "./lib/logger.ts";

const start = async (): Promise<void> => {
  await connectDB();
  const server = app.listen(env.PORT, () => {
    logger.info(`Server running on http://localhost:${env.PORT} [${env.NODE_ENV}]`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down gracefully`);
    server.close(async () => {
      await disconnectRedis();
      logger.info("Server closed");
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
};

start().catch((err) => {
  logger.error("Failed to start server:", err);
  process.exit(1);
});
