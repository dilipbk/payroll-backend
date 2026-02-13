import type { Request, Response } from "express";
import permissionService from "../services/permissionService.ts";
import asyncHandler from "../lib/asyncHandler.ts";
import { sendSuccess } from "../lib/response.ts";

const permissionController = {
  getPermissions: asyncHandler(async (req: Request, res: Response) => {
    const result = await permissionService.getAllPermissions(req.query);
    sendSuccess(res, { data: result.data, meta: result.meta });
  }),

  getPermission: asyncHandler(async (req: Request, res: Response) => {
    const permission = await permissionService.getPermissionById(req.params.id as string);
    sendSuccess(res, { data: permission });
  }),
};

export default permissionController;
