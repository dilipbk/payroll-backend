import type { Request, Response, NextFunction } from "express";

const notFoundHandler = (_req: Request, res: Response, _next: NextFunction): void => {
  res.status(404).json({ success: false, message: "Route not found" });
};

export default notFoundHandler;
