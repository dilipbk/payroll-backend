import type { Request, Response } from "express";
import authService from "../services/authService.ts";
import tokenBlacklistService from "../services/tokenBlacklistService.ts";
import asyncHandler from "../lib/asyncHandler.ts";
import { sendSuccess, sendCreated } from "../lib/response.ts";

const authController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const { username, password } = req.body;
    const { user, accessToken, refreshToken } = await authService.login(username, password, req.ip);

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
    // Blacklist the current access token
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      const token = authHeader.split(" ")[1];
      const decoded = authService.verifyAccessToken(token);
      if (decoded.jti && decoded.exp) {
        await tokenBlacklistService.add(decoded.jti, decoded.exp);
      }
    }

    await authService.logout(req.user!._id.toString());
    sendSuccess(res, { message: "Logged out successfully" });
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, { data: { user: req.user } });
  }),
};

export default authController;
