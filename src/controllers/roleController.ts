import type { Request, Response } from "express";
import roleService from "../services/roleService.ts";
import asyncHandler from "../lib/asyncHandler.ts";
import { sendSuccess, sendCreated } from "../lib/response.ts";

const roleController = {
  getRoles: asyncHandler(async (req: Request, res: Response) => {
    const result = await roleService.getAllRoles(req.query);
    sendSuccess(res, { data: result.data, meta: result.meta });
  }),

  getRole: asyncHandler(async (req: Request, res: Response) => {
    const role = await roleService.getRoleById(req.params.id as string);
    sendSuccess(res, { data: role });
  }),

  createRole: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const role = await roleService.createRole(req.body, actorId, req.ip);
    sendCreated(res, { data: role, message: "Role created successfully" });
  }),

  updateRole: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const role = await roleService.updateRole(req.params.id as string, req.body, actorId, req.ip);
    sendSuccess(res, { data: role, message: "Role updated successfully" });
  }),

  deleteRole: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    await roleService.deleteRole(req.params.id as string, actorId, req.ip);
    sendSuccess(res, { message: "Role deleted successfully" });
  }),

  assignGroups: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const role = await roleService.assignGroups(req.params.id as string, req.body.groupIds, actorId, req.ip);
    sendSuccess(res, { data: role, message: "Groups assigned successfully" });
  }),

  assignPermissions: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const role = await roleService.assignPermissions(req.params.id as string, req.body.permissionIds, actorId, req.ip);
    sendSuccess(res, { data: role, message: "Permissions assigned successfully" });
  }),
};

export default roleController;
