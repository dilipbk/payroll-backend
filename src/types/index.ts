import type { ZodType } from "zod";

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface ValidationSchema {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface PermissionDefinition {
  slug: string;
  name: string;
  route: string;
  method: HttpMethod;
  description: string;
}
