import mongoose, { type Document, type Types } from "mongoose";

export interface IGroup {
  name: string;
  slug: string;
  description: string | null;
  permissions: Types.ObjectId[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type GroupDocument = Document<Types.ObjectId> & IGroup;

const groupSchema = new mongoose.Schema<IGroup>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    description: { type: String, default: null },
    permissions: [{ type: mongoose.Schema.Types.ObjectId, ref: "Permission" }],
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

groupSchema.index({ deletedAt: 1 });

// Query middleware: exclude soft-deleted by default
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mongoose regex pre hooks don't expose getOptions() in types
groupSchema.pre(/^find/, function (this: any, next) {
  if (this.getOptions().includeSoftDeleted) return next();
  this.where({ deletedAt: null });
  next();
});

const Group = mongoose.model<IGroup>("Group", groupSchema);
export default Group;
