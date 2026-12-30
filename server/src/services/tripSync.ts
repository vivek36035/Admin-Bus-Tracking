import { getAdminDb } from '../config/firebaseAdmin';

const NON_TERMINAL_STATUSES = [
  'scheduled',
  'active',
  'in_transit',
  'started',
  'delayed',
  'en_route',
  'approaching',
  'arrived',
];

async function commitInBatches(
  updates: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown> }>,
): Promise<number> {
  const db = getAdminDb();
  let committed = 0;
  for (let i = 0; i < updates.length; i += 400) {
    const batch = db.batch();
    const slice = updates.slice(i, i + 400);
    slice.forEach(({ ref, data }) => batch.update(ref, data));
    await batch.commit();
    committed += slice.length;
  }
  return committed;
}

export async function syncBusNumberToTrips(
  schoolId: string,
  busId: string,
  busNumber: string,
): Promise<number> {
  const db = getAdminDb();
  const snap = await db
    .collection('trips')
    .where('schoolId', '==', schoolId)
    .where('busId', '==', busId)
    .where('status', 'in', NON_TERMINAL_STATUSES)
    .get();

  return commitInBatches(snap.docs.map((d) => ({ ref: d.ref, data: { busNumber } })));
}

export async function syncDriverNameToTrips(
  schoolId: string,
  driverId: string,
  driverName: string,
): Promise<number> {
  const db = getAdminDb();
  const snap = await db
    .collection('trips')
    .where('schoolId', '==', schoolId)
    .where('driverId', '==', driverId)
    .where('status', 'in', NON_TERMINAL_STATUSES)
    .get();

  return commitInBatches(snap.docs.map((d) => ({ ref: d.ref, data: { driverName } })));
}

export async function syncRouteToTrips(
  schoolId: string,
  routeId: string,
  routeName: string,
  stopsSnapshot: unknown[],
): Promise<number> {
  const db = getAdminDb();
  const snap = await db
    .collection('trips')
    .where('schoolId', '==', schoolId)
    .where('routeId', '==', routeId)
    .where('status', 'in', NON_TERMINAL_STATUSES)
    .get();

  return commitInBatches(
    snap.docs.map((d) => ({ ref: d.ref, data: { routeName, stopsSnapshot } })),
  );
}

export async function syncStudentsForRouteToTrips(
  schoolId: string,
  routeId: string,
): Promise<number> {
  const db = getAdminDb();
  const [studentsSnap, tripsSnap] = await Promise.all([
    db
      .collection('students')
      .where('schoolId', '==', schoolId)
      .where('defaultRouteId', '==', routeId)
      .where('active', '==', true)
      .get(),
    db
      .collection('trips')
      .where('schoolId', '==', schoolId)
      .where('routeId', '==', routeId)
      .where('status', 'in', NON_TERMINAL_STATUSES)
      .get(),
  ]);

  const studentIds = studentsSnap.docs.map((d) => d.id);
  const parentSet = new Set<string>();
  studentsSnap.docs.forEach((d) => {
    const gIds = d.data().guardianIds;
    if (Array.isArray(gIds)) {
      gIds.forEach((id) => {
        if (typeof id === 'string' && id) parentSet.add(id);
      });
    }
  });
  const authorizedParentIds = Array.from(parentSet);

  return commitInBatches(
    tripsSnap.docs.map((d) => ({
      ref: d.ref,
      data: { studentIds, authorizedParentIds },
    })),
  );
}
