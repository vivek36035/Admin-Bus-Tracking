import { Router } from 'express';
import { env } from '../config/env';
import { admin, getAdminDb } from '../config/firebaseAdmin';
import { requireAuth, requireRole } from '../middleware/auth';
import { writeAuditLog } from '../services/audit';

const router = Router();

type AnnouncementTarget =
  | 'all_parents'
  | 'all_drivers'
  | 'everyone'
  | 'route_parents'
  | 'trip'
  | 'driver'
  | 'pending_fees';

router.post(
  '/',
  requireAuth,
  requireRole('super_admin', 'transport_manager', 'dispatcher'),
  async (req, res) => {
    const { title, body, target, tripId, routeId, driverId } = req.body ?? {};
    if (typeof title !== 'string' || !title.trim() || typeof body !== 'string' || !body.trim()) {
      res.status(400).json({ error: 'Title and message body are required.' });
      return;
    }

    const normalizedTarget: AnnouncementTarget =
      target === 'all' ? 'all_parents' : target || 'all_parents';

    try {
      const db = getAdminDb();
      const schoolId = req.staff!.schoolId;
      const recipientSet = new Set<string>();
      let targetLabel = 'All Parents';

      if (normalizedTarget === 'all_parents' || normalizedTarget === 'everyone') {
        const parentsSnap = await db
          .collection('users')
          .where('schoolId', '==', schoolId)
          .where('role', '==', 'parent')
          .where('active', '==', true)
          .get();
        parentsSnap.docs.forEach((d) => recipientSet.add(d.id));
        targetLabel = 'All Parents';
      }

      if (normalizedTarget === 'all_drivers' || normalizedTarget === 'everyone') {
        const driversSnap = await db
          .collection('users')
          .where('schoolId', '==', schoolId)
          .where('role', '==', 'driver')
          .where('active', '==', true)
          .get();
        driversSnap.docs.forEach((d) => recipientSet.add(d.id));
        targetLabel = normalizedTarget === 'everyone' ? 'Everyone (Parents & Drivers)' : 'All Drivers';
      }

      if (normalizedTarget === 'route_parents') {
        if (typeof routeId !== 'string' || !routeId.trim()) {
          res.status(400).json({ error: 'routeId is required for Parents of Route.' });
          return;
        }
        const [routeDoc, studentsSnap] = await Promise.all([
          db.collection('routes').doc(routeId.trim()).get(),
          db
            .collection('students')
            .where('schoolId', '==', schoolId)
            .where('defaultRouteId', '==', routeId.trim())
            .where('active', '==', true)
            .get(),
        ]);
        studentsSnap.docs.forEach((d) => {
          const gIds = d.data().guardianIds;
          if (Array.isArray(gIds)) {
            gIds.forEach((uid) => {
              if (typeof uid === 'string' && uid) recipientSet.add(uid);
            });
          }
        });
        const rName = routeDoc.exists ? routeDoc.data()?.name : routeId.trim();
        targetLabel = `Parents of Route: ${rName}`;
      }

      if (normalizedTarget === 'trip') {
        if (typeof tripId !== 'string' || !tripId.trim()) {
          res.status(400).json({ error: 'tripId is required for Specific Trip.' });
          return;
        }
        const tripDoc = await db.collection('trips').doc(tripId.trim()).get();
        if (!tripDoc.exists) {
          res.status(404).json({ error: 'Selected trip not found.' });
          return;
        }
        const tripData = tripDoc.data() ?? {};
        const parentIds = tripData.authorizedParentIds;
        if (Array.isArray(parentIds)) {
          parentIds.forEach((uid) => {
            if (typeof uid === 'string' && uid) recipientSet.add(uid);
          });
        }
        if (typeof tripData.driverId === 'string' && tripData.driverId) {
          recipientSet.add(tripData.driverId);
        }
        targetLabel = `Trip: ${tripData.busNumber || ''} · ${tripData.routeName || tripId.trim()} (Parents + Driver)`;
      }

      if (normalizedTarget === 'driver') {
        if (typeof driverId !== 'string' || !driverId.trim()) {
          res.status(400).json({ error: 'driverId is required for Specific Driver.' });
          return;
        }
        recipientSet.add(driverId.trim());
        const driverUser = await db.collection('users').doc(driverId.trim()).get();
        const driverProfile = driverUser.exists
          ? driverUser.data()
          : (await db.collection('drivers').doc(driverId.trim()).get()).data();
        const dName = driverProfile?.displayName || driverProfile?.name || driverId.trim();
        targetLabel = `Driver: ${dName}`;
      }

      if (normalizedTarget === 'pending_fees') {
        const [feesSnap, studentsSnap] = await Promise.all([
          db
            .collection('studentFees')
            .where('schoolId', '==', schoolId)
            .get(),
          db
            .collection('students')
            .where('schoolId', '==', schoolId)
            .where('active', '==', true)
            .get(),
        ]);

        const feeByStudent = new Map<string, Record<string, unknown>>();
        feesSnap.docs.forEach((d) => {
          feeByStudent.set(d.id, d.data() ?? {});
        });

        let pendingStudentCount = 0;
        studentsSnap.docs.forEach((d) => {
          const fee = feeByStudent.get(d.id);
          // Skip students whose fees are already fully paid
          if (fee) {
            const total = Number(fee.totalFee) || 0;
            const paid = Number(fee.paidAmount) || 0;
            const remaining = Math.max(0, total - paid);
            if (fee.status === 'paid' || remaining <= 0) {
              return;
            }
          } else {
            // Only include students with a saved pending fee balance (never include fully paid)
            return;
          }
          pendingStudentCount += 1;
          const gIds = d.data().guardianIds;
          if (Array.isArray(gIds)) {
            gIds.forEach((uid) => {
              if (typeof uid === 'string' && uid) recipientSet.add(uid);
            });
          }
        });
        targetLabel = `Parents with Pending Fees (${pendingStudentCount} student(s))`;
      }

      const recipientUids = Array.from(recipientSet);
      const ref = db.collection('notifications').doc();
      await ref.set({
        schoolId,
        type: 'announcement',
        title: title.trim(),
        body: body.trim(),
        target: normalizedTarget,
        targetLabel,
        recipientUids,
        readByUids: [],
        tripId: normalizedTarget === 'trip' && tripId ? tripId.trim() : null,
        routeId: normalizedTarget === 'route_parents' && routeId ? routeId.trim() : null,
        driverId: normalizedTarget === 'driver' && driverId ? driverId.trim() : null,
        createdBy: req.staff!.uid,
        createdByName: req.staff!.displayName,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Server-side OneSignal push notification (keys never exposed to client!)
      let pushDispatched = false;
      let pushError: string | null = null;
      if (env.oneSignalAppId && env.oneSignalRestApiKey && recipientUids.length > 0) {
        try {
          const isV2Key = env.oneSignalRestApiKey.startsWith('os_v2_');
          const pushRes = await fetch('https://api.onesignal.com/notifications', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `${isV2Key ? 'Key' : 'Basic'} ${env.oneSignalRestApiKey}`,
            },
            body: JSON.stringify({
              app_id: env.oneSignalAppId,
              target_channel: 'push',
              include_aliases: {
                external_id: recipientUids,
              },
              headings: { en: title.trim() },
              contents: { en: body.trim() },
              priority: 10,
              android_visibility: 1,
            }),
          });
          if (pushRes.ok) {
            pushDispatched = true;
          } else {
            const errBody = await pushRes.text().catch(() => '');
            pushError = `OneSignal HTTP ${pushRes.status}: ${errBody}`;
            console.warn('[announcements] OneSignal push rejected:', pushError);
          }
        } catch (pushErr) {
          pushError = pushErr instanceof Error ? pushErr.message : 'OneSignal request failed';
          console.warn('[announcements] OneSignal push failed:', pushError);
        }
      }

      await writeAuditLog({
        staff: req.staff!,
        action: 'announcement_sent',
        targetType: 'notification',
        targetId: ref.id,
        summary: `Sent announcement "${title.trim()}" to ${targetLabel} (${recipientUids.length} recipient(s), push=${pushDispatched})`,
      });

      res.status(201).json({
        id: ref.id,
        targetLabel,
        recipientCount: recipientUids.length,
        pushDispatched,
        ...(pushError ? { pushError } : {}),
      });
    } catch (err) {
      console.error('[announcements POST]', err);
      res.status(500).json({ error: 'Failed to send announcement.' });
    }
  },
);

export default router;
