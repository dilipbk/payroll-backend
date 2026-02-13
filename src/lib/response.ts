import type { Response } from "express";
import type { PaginationMeta } from "../types/index.ts";

interface SendSuccessOptions<T> {
  data?: T | null;
  message?: string;
  statusCode?: number;
  meta?: PaginationMeta | null;
}

interface SuccessResponse<T> {
  success: true;
  message: string;
  data: T | null;
  meta?: PaginationMeta;
}

export const sendSuccess = <T>(
  res: Response,
  { data = null, message = "Success", statusCode = 200, meta = null }: SendSuccessOptions<T>,
): Response => {
  const response: SuccessResponse<T> = { success: true, message, data };
  if (meta) response.meta = meta;
  return res.status(statusCode).json(response);
};

export const sendCreated = <T>(
  res: Response,
  { data = null, message = "Created successfully" }: Pick<SendSuccessOptions<T>, "data" | "message">,
): Response => {
  return sendSuccess(res, { data, message, statusCode: 201 });
};

export const sendNoContent = (res: Response): void => {
  res.status(204).end();
};
