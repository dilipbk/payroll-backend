import { Router } from "express";
import groupController from "../controllers/groupController.ts";
import { validate } from "../validation/common.ts";
import {
  createGroupSchema,
  updateGroupSchema,
  getGroupSchema,
  listGroupsSchema,
  assignPermissionsToGroupSchema,
} from "../validation/groupValidation.ts";
import { userExpensiveLimiter } from "../config/rateLimiter.ts";

const router = Router();

router.get("/", validate(listGroupsSchema), groupController.getGroups);
router.get("/with-permissions", groupController.getGroupsWithPermissions);
router.get("/:id", validate(getGroupSchema), groupController.getGroup);
router.post("/", validate(createGroupSchema), groupController.createGroup);
router.patch("/:id", validate(updateGroupSchema), groupController.updateGroup);
router.delete("/:id", validate(getGroupSchema), groupController.deleteGroup);
router.post(
  "/:id/assign-permissions",
  userExpensiveLimiter,
  validate(assignPermissionsToGroupSchema),
  groupController.assignPermissions,
);

export default router;
