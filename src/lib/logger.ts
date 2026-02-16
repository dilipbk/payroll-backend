import winston from "winston";
import env from "../config/env.ts";

const logger = winston.createLogger({
  level: env.LOG_LEVEL,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    env.NODE_ENV === "production"
      ? winston.format.json()
      : winston.format.combine(winston.format.colorize(), winston.format.simple()),
  ),
  transports: [
    new winston.transports.Console(),
    ...(env.NODE_ENV === "production"
      ? [
          new winston.transports.File({ filename: "logs/error.log", level: "error", options: { flags: "a", mode: 0o640 } }),
          new winston.transports.File({ filename: "logs/combined.log", options: { flags: "a", mode: 0o640 } }),
        ]
      : []),
  ],
});

export default logger;
