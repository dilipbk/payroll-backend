import type { Request, Response } from "express";
import groupService from "../services/groupService.ts";
import asyncHandler from "../lib/asyncHandler.ts";
import { sendSuccess, sendCreated } from "../lib/response.ts";

const groupController = {
  getGroups: asyncHandler(async (req: Request, res: Response) => {
    const result = await groupService.getAllGroups(req.query);
    sendSuccess(res, { data: result.data, meta: result.meta });
  }),

  getGroupsWithPermissions: asyncHandler(async (req: Request, res: Response) => {
    const groups = await groupService.getAllGroupsWithPermissions();
    sendSuccess(res, { data: groups });
  }),

  getGroup: asyncHandler(async (req: Request, res: Response) => {
    const group = await groupService.getGroupById(req.params.id as string);
    sendSuccess(res, { data: group });
  }),

  createGroup: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const group = await groupService.createGroup(req.body, actorId, req.ip);
    sendCreated(res, { data: group, message: "Group created successfully" });
  }),

  updateGroup: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const group = await groupService.updateGroup(req.params.id as string, req.body, actorId, req.ip);
    sendSuccess(res, { data: group, message: "Group updated successfully" });
  }),

  deleteGroup: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    await groupService.deleteGroup(req.params.id as string, actorId, req.ip);
    sendSuccess(res, { message: "Group deleted successfully" });
  }),

  assignPermissions: asyncHandler(async (req: Request, res: Response) => {
    const actorId = req.user!._id.toString();
    const group = await groupService.assignPermissions(req.params.id as string, req.body.permissionIds, actorId, req.ip);
    sendSuccess(res, { data: group, message: "Permissions assigned successfully" });
  }),
};

export default groupController;
