import type { CorsOptions } from "cors";
import env from "./env.ts";

const allowedOrigins = env.CORS_ORIGINS.split(",").map((o) => o.trim());

const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  // CSRF-safe: all state-changing ops require Bearer token (not cookie-based),
  // strict origin validation is enforced above, and the custom Authorization
  // header provides implicit CSRF protection (browsers don't attach it cross-origin).
  credentials: true,
  optionsSuccessStatus: 200,
};

export default corsOptions;
