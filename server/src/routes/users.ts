import { Router } from 'express';
import { admin, getAdminAuth, getAdminDb } from '../config/firebaseAdmin';
import { requireAuth, requireRole } from '../middleware/auth';
import { writeAuditLog } from '../services/audit';
import type { UserRole } from '../types/models';

const router = Router();
const ALL_ROLES: readonly UserRole[] = [
  'super_admin',
  'transport_manager',
  'dispatcher',
  'driver',
  'parent',
];

router.get('/', requireAuth, requireRole('super_admin', 'transport_manager'), async (req, res) => {
  try {
    const db = getAdminDb();
    const schoolId = req.staff!.schoolId;
    const snap = await db
      .collection('users')
      .where('schoolId', '==', schoolId)
      .limit(200)
      .get();

    const users = snap.docs.map((doc) => ({ uid: doc.id, ...doc.data() }));
    res.json({ users });
  } catch (err) {
    console.error('[users GET]', err);
    res.status(500).json({ error: 'Failed to load users.' });
  }
});

// Creates a Firebase Auth account + Firestore user profile cleanly via Admin SDK
// (replaces the temporary secondary Firebase app trick in the old web admin).
router.post(
  '/provision',
  requireAuth,
  requireRole('super_admin', 'transport_manager'),
  async (req, res) => {
    const { email, password, displayName, phone, role } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' ||
      password.length < 6 ||
      typeof displayName !== 'string' ||
      !displayName.trim() ||
      !ALL_ROLES.includes(role)
    ) {
      res.status(400).json({
        error: 'Valid email, password (min 6 chars), displayName, and role are required.',
      });
      return;
    }

    if (role === 'super_admin' && req.staff!.role !== 'super_admin') {
      res.status(403).json({ error: 'Only super_admin can create another super_admin.' });
      return;
    }

    let createdUid: string | null = null;
    try {
      const auth = getAdminAuth();
      const db = getAdminDb();
      const schoolId = req.staff!.schoolId;

      const userRecord = await auth.createUser({
        email: email.trim().toLowerCase(),
        password,
        displayName: displayName.trim(),
        phoneNumber: typeof phone === 'string' && /^\+[1-9]\d{6,14}$/.test(phone.trim()) ? phone.trim() : undefined,
      });
      createdUid = userRecord.uid;

      await auth.setCustomUserClaims(userRecord.uid, { role, schoolId, active: true });

      await db.collection('users').doc(userRecord.uid).set({
        uid: userRecord.uid,
        email: email.trim().toLowerCase(),
        displayName: displayName.trim(),
        phone: typeof phone === 'string' ? phone.trim() : '',
        role,
        schoolId,
        active: true,
        fcmTokens: [],
        notificationPreferences: {
          tripStarted: true,
          approachingStop: true,
          delays: true,
          announcements: true,
        },
        preferredLanguage: 'en',
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      await writeAuditLog({
        staff: req.staff!,
        action: 'user_provisioned',
        targetType: 'user',
        targetId: userRecord.uid,
        summary: `Provisioned ${role} account for ${displayName.trim()} (${email.trim().toLowerCase()})`,
      });

      res.status(201).json({
        uid: userRecord.uid,
        email: userRecord.email,
        displayName: userRecord.displayName,
        role,
        schoolId,
      });
    } catch (err) {
      // Roll back orphaned Firebase Auth user if claim/Firestore setup fails
      if (createdUid) {
        await getAdminAuth().deleteUser(createdUid).catch(() => undefined);
      }
      const message = err instanceof Error ? err.message : 'Failed to create user account.';
      console.error('[users/provision]', err);
      res.status(400).json({ error: message });
    }
  },
);

router.patch('/:uid/role', requireAuth, requireRole('super_admin'), async (req, res) => {
  const uid = Array.isArray(req.params.uid) ? req.params.uid[0] : req.params.uid;
  const { role, active } = req.body ?? {};

  if (!uid || !uid.trim()) {
    res.status(400).json({ error: 'Valid user UID is required.' });
    return;
  }

  if (!ALL_ROLES.includes(role)) {
    res.status(400).json({ error: 'Invalid role provided.' });
    return;
  }

  if (uid === req.staff!.uid && (role !== 'super_admin' || active === false)) {
    res.status(400).json({ error: 'You cannot demote or deactivate your own super_admin account.' });
    return;
  }

  try {
    const auth = getAdminAuth();
    const db = getAdminDb();
    const schoolId = req.staff!.schoolId;

    const targetRef = db.collection('users').doc(uid);
    const targetDoc = await targetRef.get();
    if (!targetDoc.exists || targetDoc.data()?.schoolId !== schoolId) {
      res.status(404).json({ error: 'User not found in your school.' });
      return;
    }

    const existingActive = targetDoc.data()?.active !== false;
    const nextActive = typeof active === 'boolean' ? active : existingActive;

    await auth.setCustomUserClaims(uid, {
      role,
      schoolId,
      active: nextActive,
    });
    if (typeof active === 'boolean') {
      await auth.updateUser(uid, { disabled: !nextActive });
    }

    await targetRef.set(
      {
        role,
        active: nextActive,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    await writeAuditLog({
      staff: req.staff!,
      action: 'user_role_updated',
      targetType: 'user',
      targetId: uid,
      summary: `Updated role to ${role} (active=${nextActive})`,
    });

    res.json({ uid, role, active: nextActive });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update user role.';
    console.error('[users/:uid/role]', err);
    res.status(500).json({ error: message });
  }
});

export default router;
