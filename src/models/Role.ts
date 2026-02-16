import mongoose, { type Document, type Types } from "mongoose";

export interface IRole {
  name: string;
  slug: string;
  description: string | null;
  groups: Types.ObjectId[];
  permissions: Types.ObjectId[];
  isSystem: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RoleDocument = Document<Types.ObjectId> & IRole;

const roleSchema = new mongoose.Schema<IRole>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    description: { type: String, default: null },
    groups: [{ type: mongoose.Schema.Types.ObjectId, ref: "Group" }],
    permissions: [{ type: mongoose.Schema.Types.ObjectId, ref: "Permission" }],
    isSystem: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc: unknown, ret: Record<string, unknown>) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        delete ret.deletedAt;
        return ret;
      },
    },
  },
);

roleSchema.index({ deletedAt: 1 });

// Query middleware: exclude soft-deleted by default
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mongoose regex pre hooks don't expose getOptions() in types
roleSchema.pre(/^find/, function (this: any, next) {
  if (this.getOptions().includeSoftDeleted) return next();
  this.where({ deletedAt: null });
  next();
});

const Role = mongoose.model<IRole>("Role", roleSchema);
export default Role;
