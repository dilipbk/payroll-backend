import type { Request, Response } from "express";
import userService from "../services/userService.ts";
import asyncHandler from "../lib/asyncHandler.ts";
import { sendSuccess, sendCreated } from "../lib/response.ts";

const userController = {
  getUsers: asyncHandler(async (req: Request, res: Response) => {
    const result = await userService.getAllUsers(req.query);
    sendSuccess(res, { data: result.data, meta: result.meta });
  }),

  getUser: asyncHandler(async (req: Request, res: Response) => {
    const user = await userService.getUserById(req.params.id as string);
    sendSuccess(res, { data: user });
  }),

  createUser: asyncHandler(async (req: Request, res: Response) => {
    const user = await userService.createUser(req.body);
    sendCreated(res, { data: user, message: "User created successfully" });
  }),

  updateUser: asyncHandler(async (req: Request, res: Response) => {
    const user = await userService.updateUser(req.params.id as string, req.body);
    sendSuccess(res, { data: user, message: "User updated successfully" });
  }),

  deleteUser: asyncHandler(async (req: Request, res: Response) => {
    await userService.deleteUser(req.params.id as string);
    sendSuccess(res, { message: "User deleted successfully" });
  }),

  assignRoles: asyncHandler(async (req: Request, res: Response) => {
    const user = await userService.assignRoles(req.params.id as string, req.body.roleIds);
    sendSuccess(res, { data: user, message: "Roles assigned successfully" });
  }),

  getPermissions: asyncHandler(async (req: Request, res: Response) => {
    const permissions = await userService.getUserPermissions(req.params.id as string);
    sendSuccess(res, { data: permissions });
  }),
};

export default userController;
