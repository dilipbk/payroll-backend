import { Router } from "express";
import permissionController from "../controllers/permissionController.ts";
import { validate } from "../validation/common.ts";
import {
  getPermissionSchema,
  listPermissionsSchema,
} from "../validation/permissionValidation.ts";

const router = Router();

router.get("/", validate(listPermissionsSchema), permissionController.getPermissions);
router.get("/:id", validate(getPermissionSchema), permissionController.getPermission);

export default router;
