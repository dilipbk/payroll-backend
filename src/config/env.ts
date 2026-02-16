import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(8080),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  DB_NAME: z.string().default("payroll_db"),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  CORS_ORIGINS: z.string().default("http://localhost:5173"),
  LOG_LEVEL: z.enum(["error", "warn", "info", "debug"]).default("info"),
  ADMIN_DEFAULT_PASSWORD: z.string().optional(),
  TRUST_PROXY: z.coerce.number().min(0).default(0),
  REDIS_URL: z.string().url().optional(),
  RATE_LIMIT_GLOBAL_WINDOW_MS: z.coerce.number().default(15 * 60 * 1000),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().default(100),
  RATE_LIMIT_AUTH_WINDOW_MS: z.coerce.number().default(15 * 60 * 1000),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().default(10),
  RATE_LIMIT_REFRESH_WINDOW_MS: z.coerce.number().default(15 * 60 * 1000),
  RATE_LIMIT_REFRESH_MAX: z.coerce.number().default(30),
  RATE_LIMIT_USER_READ_WINDOW_MS: z.coerce.number().default(60 * 1000),
  RATE_LIMIT_USER_READ_MAX: z.coerce.number().default(60),
  RATE_LIMIT_USER_WRITE_WINDOW_MS: z.coerce.number().default(60 * 1000),
  RATE_LIMIT_USER_WRITE_MAX: z.coerce.number().default(20),
  RATE_LIMIT_USER_EXPENSIVE_WINDOW_MS: z.coerce.number().default(60 * 1000),
  RATE_LIMIT_USER_EXPENSIVE_MAX: z.coerce.number().default(5),
  PERMISSION_CACHE_TTL: z.coerce.number().min(0).default(60),
  ACCOUNT_LOCKOUT_MAX_ATTEMPTS: z.coerce.number().min(1).default(5),
  ACCOUNT_LOCKOUT_DURATION_MINUTES: z.coerce.number().min(1).default(15),
  MONGODB_POOL_SIZE: z.coerce.number().min(5).default(50),
});

export type Env = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env: Env = Object.freeze(parsed.data);
export default env;
