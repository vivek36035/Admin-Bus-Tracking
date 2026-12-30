import { Router } from 'express';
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
  if (typeof busId !== 'string' || typeof busNumber !== 'string') {
    res.status(400).json({ error: 'busId and busNumber are required.' });
    return;
  }
  try {
    const updated = await syncBusNumberToTrips(req.staff!.schoolId, busId, busNumber);
    await writeAuditLog({
      staff: req.staff!,
      action: 'sync_bus_trips',
      targetType: 'bus',
      targetId: busId,
      summary: `Synced busNumber "${busNumber}" to ${updated} non-terminal trip(s)`,
    });
    res.json({ updated });
  } catch (err) {
    console.error('[sync/bus]', err);
    res.status(500).json({ error: 'Failed to sync bus to trips.' });
  }
});

router.post('/sync/driver', requireAuth, opsRoles, async (req, res) => {
  const { driverId, driverName } = req.body ?? {};
  if (typeof driverId !== 'string' || typeof driverName !== 'string') {
    res.status(400).json({ error: 'driverId and driverName are required.' });
    return;
  }
  try {
    const updated = await syncDriverNameToTrips(req.staff!.schoolId, driverId, driverName);
    await writeAuditLog({
      staff: req.staff!,
      action: 'sync_driver_trips',
      targetType: 'driver',
      targetId: driverId,
      summary: `Synced driverName "${driverName}" to ${updated} non-terminal trip(s)`,
    });
    res.json({ updated });
  } catch (err) {
    console.error('[sync/driver]', err);
    res.status(500).json({ error: 'Failed to sync driver to trips.' });
  }
});

router.post('/sync/route', requireAuth, opsRoles, async (req, res) => {
  const { routeId, routeName, stopsSnapshot } = req.body ?? {};
  if (typeof routeId !== 'string' || typeof routeName !== 'string' || !Array.isArray(stopsSnapshot)) {
    res.status(400).json({ error: 'routeId, routeName, and stopsSnapshot[] are required.' });
    return;
  }
  try {
    const updated = await syncRouteToTrips(req.staff!.schoolId, routeId, routeName, stopsSnapshot);
    await writeAuditLog({
      staff: req.staff!,
      action: 'sync_route_trips',
      targetType: 'route',
      targetId: routeId,
      summary: `Synced route "${routeName}" (${stopsSnapshot.length} stops) to ${updated} trip(s)`,
    });
    res.json({ updated });
  } catch (err) {
    console.error('[sync/route]', err);
    res.status(500).json({ error: 'Failed to sync route to trips.' });
  }
});

router.post('/sync/route-students', requireAuth, opsRoles, async (req, res) => {
  const { routeId } = req.body ?? {};
  if (typeof routeId !== 'string' || !routeId) {
    res.status(400).json({ error: 'routeId is required.' });
    return;
  }
  try {
    const updated = await syncStudentsForRouteToTrips(req.staff!.schoolId, routeId);
    res.json({ updated });
  } catch (err) {
    console.error('[sync/route-students]', err);
    res.status(500).json({ error: 'Failed to sync students to trips.' });
  }
});

export default router;
