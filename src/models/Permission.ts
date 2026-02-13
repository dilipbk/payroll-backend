import mongoose, { type Document, type Types } from "mongoose";
import type { HttpMethod } from "../types/index.ts";

export interface IPermission {
  slug: string;
  name: string;
  route: string;
  method: HttpMethod;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PermissionDocument = Document<Types.ObjectId> & IPermission;

const permissionSchema = new mongoose.Schema<IPermission>(
  {
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    route: { type: String, required: true },
    method: {
      type: String,
      required: true,
      uppercase: true,
      enum: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    },
    description: { type: String, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc: unknown, ret: Record<string, unknown>) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

permissionSchema.index({ route: 1, method: 1 }, { unique: true });

const Permission = mongoose.model<IPermission>("Permission", permissionSchema);
export default Permission;
