import type { Request, Response } from "express";
import authService from "../services/authService.ts";
import asyncHandler from "../lib/asyncHandler.ts";
import { sendSuccess, sendCreated } from "../lib/response.ts";

const authController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const { username, password } = req.body;
    const { user, accessToken, refreshToken } = await authService.login(username, password);

    sendSuccess(res, {
      data: { user, accessToken, refreshToken },
      message: "Login successful",
    });
  }),

  register: asyncHandler(async (req: Request, res: Response) => {
    const { user, accessToken, refreshToken } = await authService.register(req.body);

    sendCreated(res, {
      data: { user, accessToken, refreshToken },
      message: "Registration successful",
    });
  }),

  refreshToken: asyncHandler(async (req: Request, res: Response) => {
    const { refreshToken: oldToken } = req.body;
    const { accessToken, refreshToken } = await authService.refreshTokens(oldToken);

    sendSuccess(res, {
      data: { accessToken, refreshToken },
      message: "Token refreshed",
    });
  }),

  logout: asyncHandler(async (req: Request, res: Response) => {
    await authService.logout(req.user!._id.toString());
    sendSuccess(res, { message: "Logged out successfully" });
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, { data: { user: req.user } });
  }),
};

export default authController;
