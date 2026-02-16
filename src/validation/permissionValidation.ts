import { idParam, paginationQuery } from "./common.ts";

export const getPermissionSchema = { params: idParam } as const;
export const listPermissionsSchema = { query: paginationQuery } as const;
