import type { Request, Response, NextFunction } from "express";
import authService from "../services/authService.ts";
import userRepository from "../repositories/userRepository.ts";
import tokenBlacklistService from "../services/tokenBlacklistService.ts";
import { UnauthorizedError } from "../errors/index.ts";
import type { UserDocument } from "../models/User.ts";

const authenticate = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedError("No token provided");
    }

    const token = authHeader.split(" ")[1];
    const decoded = authService.verifyAccessToken(token);

    if (decoded.jti && await tokenBlacklistService.isBlacklisted(decoded.jti)) {
      throw new UnauthorizedError("Token has been revoked");
    }

    const user = await userRepository.findById(decoded.userId) as UserDocument | null;
    if (!user || !user.isActive) {
      throw new UnauthorizedError("User not found or inactive");
    }

    req.user = user;
    next();
  } catch (error: unknown) {
    if (error instanceof Error && (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError")) {
      return next(new UnauthorizedError(error.message));
    }
    next(error);
  }
};

export default authenticate;
