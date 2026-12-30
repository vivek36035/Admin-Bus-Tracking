import { Router } from 'express';
import { getAdminDb } from '../config/firebaseAdmin';
import { requireAuth } from '../middleware/auth';

const router = Router();

router.get('/config', requireAuth, async (req, res) => {
  try {
    const db = getAdminDb();
    const schoolId = req.staff!.schoolId;
    const doc = await db.collection('schools').doc(schoolId).get();
    const data = doc.exists ? doc.data() ?? {} : {};

    res.json({
      schoolId,
      name: typeof data.name === 'string' ? data.name : 'School Campus',
      schoolLat: typeof data.schoolLat === 'number' ? data.schoolLat : null,
      schoolLng: typeof data.schoolLng === 'number' ? data.schoolLng : null,
      schoolLocationName:
        typeof data.schoolLocationName === 'string' ? data.schoolLocationName : 'School Campus',
      staleLocationThresholdSeconds:
        typeof data.staleLocationThresholdSeconds === 'number'
          ? data.staleLocationThresholdSeconds
          : 45,
      defaultGeofenceRadiusMeters:
        typeof data.defaultGeofenceRadiusMeters === 'number'
          ? data.defaultGeofenceRadiusMeters
          : 250,
    });
  } catch (err) {
    console.error('[live/config]', err);
    res.status(500).json({ error: 'Failed to load live tracking config.' });
  }
});

export default router;
