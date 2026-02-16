import mongoose, { type Document, type Types } from "mongoose";

export interface IGroup {
  name: string;
  slug: string;
  description: string | null;
  permissions: Types.ObjectId[];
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

const Group = mongoose.model<IGroup>("Group", groupSchema);
export default Group;
