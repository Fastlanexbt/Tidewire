import type { DbClient, Prisma } from '@tidewire/db';
import type { Actor } from '../context';

export interface AuditEntry {
  organizationId?: string | null;
  actor: Actor;
  /** For example "payment.approve" or "payment.adminAccept". */
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
}

/**
 * Appends to the audit log (an append-only table). Pass the SAME `db` handle as the state change so the
 * audit row commits or rolls back with it. Never put secrets, tokens or signatures in `metadata`.
 */
export async function writeAudit(db: DbClient, entry: AuditEntry): Promise<void> {
  const { actor } = entry;
  const hasUser = actor.kind === 'user' || actor.kind === 'admin';
  await db.auditLog.create({
    data: {
      organizationId: entry.organizationId ?? null,
      actorUserId: hasUser ? actor.userId : null,
      actorType: actor.kind === 'user' ? 'user' : actor.kind === 'admin' ? 'admin' : 'system',
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      ip: hasUser ? (actor.ip ?? null) : null,
      userAgent: hasUser ? (actor.userAgent ?? null) : null,
      metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
