import mongoose, { type Document, type Types } from "mongoose";

export interface IPolicy {
  name: string;
  slug: string;
  description: string | null;
  effect: "allow" | "deny";
  actions: string[];
  conditions: Array<{
    attribute: string;
    operator: string;
    value: unknown;
  }>;
  fields: string[] | null;
  roles: Types.ObjectId[];
  priority: number;
  isSystem: boolean;
  isGlobal: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PolicyDocument = Document<Types.ObjectId> & IPolicy;

const conditionSchema = new mongoose.Schema(
  {
    attribute: { type: String, required: true },
    operator: {
      type: String,
      required: true,
      enum: ["$eq", "$ne", "$gt", "$gte", "$lt", "$lte", "$in", "$nin", "$exists", "$regex"],
    },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { _id: false },
);

const policySchema = new mongoose.Schema<IPolicy>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    description: { type: String, default: null },
    effect: { type: String, required: true, enum: ["allow", "deny"] },
    actions: {
      type: [String],
      required: true,
      validate: [(val: string[]) => val.length > 0, "At least one action is required"],
    },
    conditions: { type: [conditionSchema], default: [] },
    fields: { type: [String], default: null },
    roles: [{ type: mongoose.Schema.Types.ObjectId, ref: "Role" }],
    priority: { type: Number, default: 0 },
    isSystem: { type: Boolean, default: false },
    isGlobal: { type: Boolean, default: false },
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

// Indexes
policySchema.index({ slug: 1 }, { unique: true });
policySchema.index({ roles: 1 });
policySchema.index({ deletedAt: 1 });
policySchema.index({ effect: 1, priority: -1 });
policySchema.index({ isGlobal: 1 });

// Query middleware: exclude soft-deleted by default
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mongoose regex pre hooks don't expose getOptions() in types
policySchema.pre(/^find/, function (this: any, next) {
  if (this.getOptions().includeSoftDeleted) return next();
  this.where({ deletedAt: null });
  next();
});

const Policy = mongoose.model<IPolicy>("Policy", policySchema);
export default Policy;
