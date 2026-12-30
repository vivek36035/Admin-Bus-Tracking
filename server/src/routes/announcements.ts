import { Router } from 'express';
import { env } from '../config/env';
import { admin, getAdminDb } from '../config/firebaseAdmin';
import { requireAuth, requireRole } from '../middleware/auth';
import { writeAuditLog } from '../services/audit';

const router = Router();

router.post(
  '/',
  requireAuth,
  requireRole('super_admin', 'transport_manager', 'dispatcher'),
  async (req, res) => {
    const { title, body, target, tripId } = req.body ?? {};
    if (typeof title !== 'string' || !title.trim() || typeof body !== 'string' || !body.trim()) {
      res.status(400).json({ error: 'Title and message body are required.' });
      return;
    }

    try {
      const db = getAdminDb();
      const schoolId = req.staff!.schoolId;
      let recipientUids: string[] = [];

      if (target === 'trip' && typeof tripId === 'string' && tripId.trim()) {
        const tripDoc = await db.collection('trips').doc(tripId.trim()).get();
        if (!tripDoc.exists) {
          res.status(404).json({ error: 'Selected trip not found.' });
          return;
        }
        const parentIds = tripDoc.data()?.authorizedParentIds;
        recipientUids = Array.isArray(parentIds) ? parentIds : [];
      } else {
        const parentsSnap = await db
          .collection('users')
          .where('schoolId', '==', schoolId)
          .where('role', '==', 'parent')
          .where('active', '==', true)
          .get();
        recipientUids = parentsSnap.docs.map((d) => d.id);
      }

      const ref = db.collection('notifications').doc();
      await ref.set({
        schoolId,
        type: 'announcement',
        title: title.trim(),
        body: body.trim(),
        recipientUids,
        readByUids: [],
        tripId: target === 'trip' && tripId ? tripId.trim() : null,
        createdBy: req.staff!.uid,
        createdByName: req.staff!.displayName,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Optional server-side OneSignal push notification (keys never exposed to client!)
      let pushDispatched = false;
      if (env.oneSignalAppId && env.oneSignalRestApiKey && recipientUids.length > 0) {
        try {
          const pushRes = await fetch('https://onesignal.com/api/v1/notifications', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Basic ${env.oneSignalRestApiKey}`,
            },
            body: JSON.stringify({
              app_id: env.oneSignalAppId,
              include_external_user_ids: recipientUids,
              headings: { en: title.trim() },
              contents: { en: body.trim() },
            }),
          });
          pushDispatched = pushRes.ok;
        } catch (pushErr) {
          console.warn('[announcements] OneSignal push failed:', pushErr);
        }
      }

      await writeAuditLog({
        staff: req.staff!,
        action: 'announcement_sent',
        targetType: 'notification',
        targetId: ref.id,
        summary: `Sent announcement "${title.trim()}" to ${recipientUids.length} recipient(s)`,
      });

      res.status(201).json({
        id: ref.id,
        recipientCount: recipientUids.length,
        pushDispatched,
      });
    } catch (err) {
      console.error('[announcements POST]', err);
      res.status(500).json({ error: 'Failed to send announcement.' });
    }
  },
);

export default router;
