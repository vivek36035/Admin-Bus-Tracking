import { admin, getAdminDb } from '../config/firebaseAdmin';
import type { AuthenticatedStaff } from '../types/models';

export interface AuditEntryInput {
  staff: AuthenticatedStaff;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
}

export async function writeAuditLog(input: AuditEntryInput): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection('auditLogs').doc();
  await ref.set({
    logId: ref.id,
    schoolId: input.staff.schoolId,
    actorUid: input.staff.uid,
    actorRole: input.staff.role,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    summary: input.summary,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}
