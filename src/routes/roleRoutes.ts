import { Router } from "express";
import roleController from "../controllers/roleController.ts";
import { validate } from "../validation/common.ts";
import {
  createRoleSchema,
  updateRoleSchema,
  getRoleSchema,
  listRolesSchema,
  assignGroupsSchema,
  assignPermissionsToRoleSchema,
} from "../validation/roleValidation.ts";
import { userExpensiveLimiter } from "../config/rateLimiter.ts";

const router = Router();

router.get("/", validate(listRolesSchema), roleController.getRoles);
router.get("/:id", validate(getRoleSchema), roleController.getRole);
router.post("/", validate(createRoleSchema), roleController.createRole);
router.patch("/:id", validate(updateRoleSchema), roleController.updateRole);
router.delete("/:id", validate(getRoleSchema), roleController.deleteRole);
router.patch("/:id/assign-groups", userExpensiveLimiter, validate(assignGroupsSchema), roleController.assignGroups);
router.patch(
  "/:id/assign-permissions",
  userExpensiveLimiter,
  validate(assignPermissionsToRoleSchema),
  roleController.assignPermissions,
);

export default router;
