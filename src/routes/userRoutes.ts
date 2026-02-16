import { Router } from "express";
import userController from "../controllers/userController.ts";
import authorize from "../middlewares/authorize.ts";
import selfOrAuthorize from "../middlewares/selfOrAuthorize.ts";
import { validate } from "../validation/common.ts";
import {
  createUserSchema,
  updateUserSchema,
  getUserSchema,
  listUsersSchema,
  assignRolesSchema,
} from "../validation/userValidation.ts";
import { userExpensiveLimiter } from "../config/rateLimiter.ts";

const router = Router();

// Admin-only (no :id, require permission)
router.get("/", authorize, validate(listUsersSchema), userController.getUsers);
router.post("/", authorize, validate(createUserSchema), userController.createUser);

// Self-or-authorized (user can access own resource, OR admin with permission)
router.get("/:id", validate(getUserSchema), selfOrAuthorize, userController.getUser);
router.patch("/:id", validate(updateUserSchema), selfOrAuthorize, userController.updateUser);
router.delete("/:id", validate(getUserSchema), selfOrAuthorize, userController.deleteUser);
router.get("/:id/permissions", validate(getUserSchema), selfOrAuthorize, userController.getPermissions);

// Admin-only (never self-service)
router.patch("/:id/assign-roles", authorize, userExpensiveLimiter, validate(assignRolesSchema), userController.assignRoles);

export default router;
