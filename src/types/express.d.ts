import type { HydratedDocument } from "mongoose";
import type { IUser, IUserMethods, IUserVirtuals } from "../models/User.ts";

declare global {
  namespace Express {
    interface Request {
      user?: HydratedDocument<IUser, IUserMethods & IUserVirtuals>;
      allowedFields?: string[] | null;
      matchedAction?: string;
    }
  }
}
