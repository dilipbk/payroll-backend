import { Router } from "express";
import authRoutes from "./authRoutes.ts";
import userRoutes from "./userRoutes.ts";
import roleRoutes from "./roleRoutes.ts";
import permissionRoutes from "./permissionRoutes.ts";
import groupRoutes from "./groupRoutes.ts";
import authenticate from "../middlewares/authenticate.ts";
import authorize from "../middlewares/authorize.ts";
import { userReadLimiter, userWriteLimiter } from "../config/rateLimiter.ts";

const router = Router();

// Public routes
router.use("/auth", authRoutes);

// Protected routes -- require authentication + per-user rate limits
// /users has per-route authorize/selfOrAuthorize (see userRoutes.ts)
router.use("/users", authenticate, userReadLimiter, userWriteLimiter, userRoutes);

// Other protected routes require authentication + authorization + per-user rate limits
router.use("/roles", authenticate, authorize, userReadLimiter, userWriteLimiter, roleRoutes);
router.use("/permissions", authenticate, authorize, userReadLimiter, userWriteLimiter, permissionRoutes);
router.use("/groups", authenticate, authorize, userReadLimiter, userWriteLimiter, groupRoutes);

export default router;
