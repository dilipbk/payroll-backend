import { Router } from "express";
import authRoutes from "./authRoutes.ts";
import userRoutes from "./userRoutes.ts";
import roleRoutes from "./roleRoutes.ts";
import policyRoutes from "./policyRoutes.ts";
import authenticate from "../middlewares/authenticate.ts";
import authorize from "../middlewares/authorize.ts";
import { userReadLimiter, userWriteLimiter } from "../config/rateLimiter.ts";

const router = Router();

// Public routes
router.use("/auth", authRoutes);

// Protected routes -- require authentication + authorization + per-user rate limits
router.use("/users", authenticate, authorize, userReadLimiter, userWriteLimiter, userRoutes);
router.use("/roles", authenticate, authorize, userReadLimiter, userWriteLimiter, roleRoutes);
router.use("/policies", authenticate, authorize, userReadLimiter, userWriteLimiter, policyRoutes);

export default router;
