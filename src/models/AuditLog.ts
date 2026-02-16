import mongoose, { type Document, type Types } from "mongoose";

export interface IAuditLog {
  actor: Types.ObjectId | null;
  action: string;
  resource: string;
  resourceId: unknown;
  changes: unknown;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export type AuditLogDocument = Document<Types.ObjectId> & IAuditLog;

const auditLogSchema = new mongoose.Schema<IAuditLog>(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    action: { type: String, required: true },
    resource: { type: String, required: true },
    resourceId: { type: mongoose.Schema.Types.Mixed, default: null },
    changes: { type: mongoose.Schema.Types.Mixed, default: null },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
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

auditLogSchema.index({ actor: 1 });
auditLogSchema.index({ resource: 1, resourceId: 1 });
auditLogSchema.index({ createdAt: 1 });

const AuditLog = mongoose.model<IAuditLog>("AuditLog", auditLogSchema);
export default AuditLog;
