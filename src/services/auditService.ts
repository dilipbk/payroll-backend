import AuditLog from "../models/AuditLog.ts";
import logger from "../lib/logger.ts";

interface AuditEntry {
  actor?: string | null;
  action: string;
  resource: string;
  resourceId?: unknown;
  changes?: unknown;
  ip?: string | null;
  userAgent?: string | null;
}

const auditService = {
  log(entry: AuditEntry): void {
    AuditLog.create({
      actor: entry.actor ?? null,
      action: entry.action,
      resource: entry.resource,
      resourceId: entry.resourceId ?? null,
      changes: entry.changes ?? null,
      ip: entry.ip ?? null,
      userAgent: entry.userAgent ?? null,
    }).catch((err: unknown) => {
      logger.error("Audit log write failed:", err);
    });
  },
};

export default auditService;
