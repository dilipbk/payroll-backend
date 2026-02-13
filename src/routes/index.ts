import { Router } from "express";
import authRoutes from "./authRoutes.ts";
import userRoutes from "./userRoutes.ts";
import roleRoutes from "./roleRoutes.ts";
import permissionRoutes from "./permissionRoutes.ts";
import groupRoutes from "./groupRoutes.ts";
import authenticate from "../middlewares/authenticate.ts";
import authorize from "../middlewares/authorize.ts";

const router = Router();

// Public routes
router.use("/auth", authRoutes);

// Protected routes -- require authentication + authorization
router.use("/users", authenticate, authorize, userRoutes);
router.use("/roles", authenticate, authorize, roleRoutes);
router.use("/permissions", authenticate, authorize, permissionRoutes);
router.use("/groups", authenticate, authorize, groupRoutes);

export default router;
