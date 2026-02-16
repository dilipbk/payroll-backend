import { Router } from "express";
import authController from "../controllers/authController.ts";
import { validate } from "../validation/common.ts";
import { loginSchema, registerSchema, refreshTokenSchema } from "../validation/authValidation.ts";
import authenticate from "../middlewares/authenticate.ts";
import { authLimiter, refreshLimiter } from "../config/rateLimiter.ts";

const router = Router();

router.post("/login", authLimiter, validate(loginSchema), authController.login);
router.post("/register", authLimiter, validate(registerSchema), authController.register);
router.post("/refresh-token", refreshLimiter, validate(refreshTokenSchema), authController.refreshToken);
router.post("/logout", authenticate, authController.logout);
router.get("/me", authenticate, authController.me);

export default router;
