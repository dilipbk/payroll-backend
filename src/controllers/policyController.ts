import type { Request, Response } from "express";
import policyService from "../services/policyService.ts";
import asyncHandler from "../lib/asyncHandler.ts";
import { sendSuccess, sendCreated } from "../lib/response.ts";

const policyController = {
  getSchema: asyncHandler(async (_req: Request, res: Response) => {
    sendSuccess(res, {
      data: policyService.getSchema(),
      message: "Policy schema retrieved",
    });
  }),

  getPolicies: asyncHandler(async (req: Request, res: Response) => {
    const result = await policyService.getAllPolicies(req.query);
    sendSuccess(res, { data: result.data, meta: result.meta });
  }),

  getPolicy: asyncHandler(async (req: Request, res: Response) => {
    const policy = await policyService.getPolicyById(req.params.id as string);
    sendSuccess(res, { data: policy });
  }),

  createPolicy: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const policy = await policyService.createPolicy(req.body, actorId, req.ip);
    sendCreated(res, { data: policy, message: "Policy created successfully" });
  }),

  updatePolicy: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const policy = await policyService.updatePolicy(req.params.id as string, req.body, actorId, req.ip);
    sendSuccess(res, { data: policy, message: "Policy updated successfully" });
  }),

  deletePolicy: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    await policyService.deletePolicy(req.params.id as string, actorId, req.ip);
    sendSuccess(res, { message: "Policy deleted successfully" });
  }),
};

export default policyController;
