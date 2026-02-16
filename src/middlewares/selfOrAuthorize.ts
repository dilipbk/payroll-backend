import type { Request, Response, NextFunction } from "express";
import authorize from "./authorize.ts";

const selfOrAuthorize = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const userId = req.user?._id?.toString();
  const targetId = req.params?.id;

  if (userId && targetId && userId === targetId) {
    return next();
  }

  return authorize(req, res, next);
};

export default selfOrAuthorize;
