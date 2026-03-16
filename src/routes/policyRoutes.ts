import { Router } from "express";
import policyController from "../controllers/policyController.ts";
import { validate } from "../validation/common.ts";
import {
  createPolicySchema,
  updatePolicySchema,
  getPolicySchema,
  listPoliciesSchema,
} from "../validation/policyValidation.ts";

const router = Router();

router.get("/", validate(listPoliciesSchema), policyController.getPolicies);
router.get("/schema", policyController.getSchema);
router.get("/:id", validate(getPolicySchema), policyController.getPolicy);
router.post("/", validate(createPolicySchema), policyController.createPolicy);
router.patch("/:id", validate(updatePolicySchema), policyController.updatePolicy);
router.delete("/:id", validate(getPolicySchema), policyController.deletePolicy);

export default router;
