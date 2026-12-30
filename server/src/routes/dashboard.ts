import { Router } from 'express';
import { getAdminDb } from '../config/firebaseAdmin';
import { requireAuth } from '../middleware/auth';
import type { DashboardSummary } from '../types/models';

const router = Router();

router.get('/summary', requireAuth, async (req, res) => {
  try {
    const db = getAdminDb();
    const schoolId = req.staff!.schoolId;

    const [
      busesSnap,
      driversSnap,
      studentsSnap,
      routesSnap,
      activeTripsSnap,
      openAlertsSnap,
    ] = await Promise.all([
      db.collection('buses').where('schoolId', '==', schoolId).where('active', '==', true).count().get(),
      db.collection('drivers').where('schoolId', '==', schoolId).where('active', '==', true).count().get(),
      db.collection('students').where('schoolId', '==', schoolId).where('active', '==', true).count().get(),
      db.collection('routes').where('schoolId', '==', schoolId).where('active', '==', true).count().get(),
      db
        .collection('trips')
        .where('schoolId', '==', schoolId)
        .where('status', 'in', ['active', 'in_transit', 'started', 'delayed', 'en_route', 'approaching', 'arrived'])
        .count()
        .get(),
      db
        .collection('exceptions')
        .where('schoolId', '==', schoolId)
        .where('status', 'in', ['open', 'acknowledged'])
        .count()
        .get(),
    ]);

    const summary: DashboardSummary = {
      activeBuses: busesSnap.data().count,
      activeDrivers: driversSnap.data().count,
      activeStudents: studentsSnap.data().count,
      activeRoutes: routesSnap.data().count,
      activeTrips: activeTripsSnap.data().count,
      openAlerts: openAlertsSnap.data().count,
    };

    res.json(summary);
  } catch (err) {
    console.error('[dashboard/summary]', err);
    res.status(500).json({ error: 'Failed to load dashboard summary.' });
  }
});

export default router;
