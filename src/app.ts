import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import corsOptions from "./config/cors.ts";
import { apiLimiter } from "./config/rateLimiter.ts";
import logger from "./lib/logger.ts";
import notFoundHandler from "./middlewares/notFound.ts";
import errorHandler from "./middlewares/errorHandler.ts";
import routes from "./routes/index.ts";

const app = express();

// Security
app.use(helmet());
app.use(cors(corsOptions));
app.use(apiLimiter);

// Body parsing
app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: false }));

// HTTP request logging via Morgan -> Winston
const morganStream: morgan.StreamOptions = { write: (message: string) => logger.info(message.trim()) };
app.use(morgan("combined", { stream: morganStream }));

// API routes
app.use("/api/v1", routes);

// Error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
