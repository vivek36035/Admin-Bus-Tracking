import { Router } from 'express';
import { getAdminDb } from '../config/firebaseAdmin';
import { requireAuth, requireRole } from '../middleware/auth';
import { writeAuditLog } from '../services/audit';
import {
  syncBusNumberToTrips,
  syncDriverNameToTrips,
  syncRouteToTrips,
  syncStudentsForRouteToTrips,
} from '../services/tripSync';

const router = Router();
const opsRoles = requireRole('super_admin', 'transport_manager');

router.post('/sync/bus', requireAuth, opsRoles, async (req, res) => {
  const { busId, busNumber } = req.body ?? {};
  if (
    typeof busId !== 'string' ||
    !busId.trim() ||
    typeof busNumber !== 'string' ||
    !busNumber.trim()
  ) {
    res.status(400).json({ error: 'busId and busNumber are required.' });
    return;
  }
  try {
    const updated = await syncBusNumberToTrips(req.staff!.schoolId, busId.trim(), busNumber.trim());
    await writeAuditLog({
      staff: req.staff!,
      action: 'sync_bus_trips',
      targetType: 'bus',
      targetId: busId.trim(),
      summary: `Synced busNumber "${busNumber.trim()}" to ${updated} non-terminal trip(s)`,
    });
    res.json({ updated });
  } catch (err) {
    console.error('[sync/bus]', err);
    res.status(500).json({ error: 'Failed to sync bus to trips.' });
  }
});

router.post('/sync/driver', requireAuth, opsRoles, async (req, res) => {
  const { driverId, driverName } = req.body ?? {};
  if (
    typeof driverId !== 'string' ||
    !driverId.trim() ||
    typeof driverName !== 'string' ||
    !driverName.trim()
  ) {
    res.status(400).json({ error: 'driverId and driverName are required.' });
    return;
  }
  try {
    const updated = await syncDriverNameToTrips(
      req.staff!.schoolId,
      driverId.trim(),
      driverName.trim(),
    );
    await writeAuditLog({
      staff: req.staff!,
      action: 'sync_driver_trips',
      targetType: 'driver',
      targetId: driverId.trim(),
      summary: `Synced driverName "${driverName.trim()}" to ${updated} non-terminal trip(s)`,
    });
    res.json({ updated });
  } catch (err) {
    console.error('[sync/driver]', err);
    res.status(500).json({ error: 'Failed to sync driver to trips.' });
  }
});

router.post('/sync/route', requireAuth, opsRoles, async (req, res) => {
  const { routeId, routeName, stopsSnapshot } = req.body ?? {};
  if (
    typeof routeId !== 'string' ||
    !routeId.trim() ||
    typeof routeName !== 'string' ||
    !routeName.trim() ||
    !Array.isArray(stopsSnapshot)
  ) {
    res.status(400).json({ error: 'routeId, routeName, and stopsSnapshot[] are required.' });
    return;
  }
  const hasValidStops = stopsSnapshot.every(
    (s) =>
      s &&
      typeof s === 'object' &&
      typeof s.name === 'string' &&
      typeof s.lat === 'number' &&
      typeof s.lng === 'number',
  );
  if (!hasValidStops) {
    res.status(400).json({ error: 'Each stop in stopsSnapshot must include name, lat, and lng.' });
    return;
  }
  try {
    const routeDoc = await getAdminDb().collection('routes').doc(routeId.trim()).get();
    if (!routeDoc.exists || routeDoc.data()?.schoolId !== req.staff!.schoolId) {
      res.status(404).json({ error: 'Route not found in your school.' });
      return;
    }
    const updated = await syncRouteToTrips(
      req.staff!.schoolId,
      routeId.trim(),
      routeName.trim(),
      stopsSnapshot,
    );
    await writeAuditLog({
      staff: req.staff!,
      action: 'sync_route_trips',
      targetType: 'route',
      targetId: routeId.trim(),
      summary: `Synced route "${routeName.trim()}" (${stopsSnapshot.length} stops) to ${updated} trip(s)`,
    });
    res.json({ updated });
  } catch (err) {
    console.error('[sync/route]', err);
    res.status(500).json({ error: 'Failed to sync route to trips.' });
  }
});

router.post('/sync/route-students', requireAuth, opsRoles, async (req, res) => {
  const { routeId } = req.body ?? {};
  if (typeof routeId !== 'string' || !routeId.trim()) {
    res.status(400).json({ error: 'routeId is required.' });
    return;
  }
  try {
    const updated = await syncStudentsForRouteToTrips(req.staff!.schoolId, routeId.trim());
    await writeAuditLog({
      staff: req.staff!,
      action: 'sync_route_students',
      targetType: 'route',
      targetId: routeId.trim(),
      summary: `Synced active students to ${updated} non-terminal trip(s)`,
    });
    res.json({ updated });
  } catch (err) {
    console.error('[sync/route-students]', err);
    res.status(500).json({ error: 'Failed to sync students to trips.' });
  }
});

export default router;
