import { Router } from "express";
import userController from "../controllers/userController.ts";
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

router.get("/", validate(listUsersSchema), userController.getUsers);
router.get("/:id", validate(getUserSchema), userController.getUser);
router.post("/", validate(createUserSchema), userController.createUser);
router.patch("/:id", validate(updateUserSchema), userController.updateUser);
router.delete("/:id", validate(getUserSchema), userController.deleteUser);
router.patch("/:id/assign-roles", userExpensiveLimiter, validate(assignRolesSchema), userController.assignRoles);
router.get("/:id/permissions", validate(getUserSchema), userController.getPermissions);

export default router;
