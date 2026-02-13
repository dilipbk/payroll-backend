import env from "./config/env.ts";
import app from "./app.ts";
import connectDB from "./config/database.ts";
import logger from "./lib/logger.ts";

const start = async (): Promise<void> => {
  await connectDB();
  app.listen(env.PORT, () => {
    logger.info(`Server running on http://localhost:${env.PORT} [${env.NODE_ENV}]`);
  });
};

start().catch((err) => {
  logger.error("Failed to start server:", err);
  process.exit(1);
});
