import { Router } from "express";
import roleController from "../controllers/roleController.ts";
import { validate } from "../validation/common.ts";
import {
  createRoleSchema,
  updateRoleSchema,
  getRoleSchema,
  listRolesSchema,
  assignPoliciesSchema,
} from "../validation/roleValidation.ts";
import { userExpensiveLimiter } from "../config/rateLimiter.ts";

const router = Router();

router.get("/", validate(listRolesSchema), roleController.getRoles);
router.get("/:id", validate(getRoleSchema), roleController.getRole);
router.post("/", validate(createRoleSchema), roleController.createRole);
router.patch("/:id", validate(updateRoleSchema), roleController.updateRole);
router.delete("/:id", validate(getRoleSchema), roleController.deleteRole);
router.patch("/:id/assign-policies", userExpensiveLimiter, validate(assignPoliciesSchema), roleController.assignPolicies);

export default router;
