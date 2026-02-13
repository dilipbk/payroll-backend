import type { Request, Response, NextFunction } from "express";

const notFoundHandler = (req: Request, res: Response, _next: NextFunction): void => {
  res
    .status(404)
    .json({ success: false, message: `Route ${req.method} ${req.originalUrl} not found` });
};

export default notFoundHandler;
