export type UserRole =
  | 'super_admin'
  | 'transport_manager'
  | 'dispatcher'
  | 'driver'
  | 'parent';

export const ADMIN_STAFF_ROLES: readonly UserRole[] = [
  'super_admin',
  'transport_manager',
  'dispatcher',
];

export const isAdminStaffRole = (role: unknown): role is UserRole =>
  typeof role === 'string' && ADMIN_STAFF_ROLES.includes(role as UserRole);

export interface StaffProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  schoolId: string;
}

export interface DashboardSummary {
  activeBuses: number;
  activeDrivers: number;
  activeStudents: number;
  activeRoutes: number;
  activeTrips: number;
  openAlerts: number;
}

export type TripDirection = 'morning_pickup' | 'afternoon_dropoff';
export type TripStatus = 'scheduled' | 'active' | 'completed' | 'cancelled';

export interface RouteStop {
  stopId: string;
  name: string;
  order: number;
  lat: number;
  lng: number;
  plannedMorningTime?: string;
  plannedAfternoonTime?: string;
  geofenceRadiusMeters?: number;
}

export interface RouteRecord {
  routeId: string;
  schoolId: string;
  name: string;
  code?: string;
  direction?: string;
  description?: string;
  active: boolean;
  stops: RouteStop[];
}

export interface LiveLocation {
  lat: number;
  lng: number;
  accuracy?: number;
  speed?: number;
  heading?: number;
  timestamp: number;
  driverId?: string;
  busId?: string;
  status?: string;
  active?: boolean;
  isDemo?: boolean;
}

export interface TripRecord {
  tripId: string;
  schoolId: string;
  date: string;
  direction: TripDirection;
  routeId: string;
  routeName: string;
  busId: string;
  busNumber: string;
  driverId: string;
  driverName: string;
  studentIds?: string[];
  authorizedParentIds?: string[];
  stopsSnapshot?: RouteStop[];
  status: TripStatus;
  scheduledStartTime?: string;
  cancelledReason?: string;
  etaMinutes?: number;
  etaStopId?: string;
  lastLocationAt?: unknown;
  liveLocation?: LiveLocation | null;
  studentPickupStatus?: Record<string, unknown>;
}

export interface SchoolConfig {
  schoolId: string;
  name: string;
  schoolLat: number | null;
  schoolLng: number | null;
  schoolLocationName: string;
  staleLocationThresholdSeconds: number;
  defaultGeofenceRadiusMeters: number;
}

export interface BusRecord {
  busId: string;
  schoolId: string;
  registrationNumber: string;
  model?: string;
  capacity?: number;
  active: boolean;
  currentDriverId?: string;
  assignedRouteId?: string;
  notes?: string;
}

export interface DriverRecord {
  driverId: string;
  schoolId: string;
  name: string;
  email: string;
  phone?: string;
  licenseNumber?: string;
  active: boolean;
  assignedBusId?: string;
}

export interface UserRecord {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  role: UserRole;
  schoolId: string;
  active: boolean;
}

export interface StudentRecord {
  studentId: string;
  schoolId: string;
  name: string;
  grade?: string;
  section?: string;
  guardianIds: string[];
  defaultRouteId?: string;
  defaultStopId?: string;
  active: boolean;
}

export interface ExceptionRecord {
  exceptionId: string;
  schoolId: string;
  tripId?: string;
  driverId?: string;
  busId?: string;
  routeId?: string;
  type: 'delay' | 'breakdown' | 'obstruction' | 'emergency' | string;
  severity: 'low' | 'medium' | 'high' | 'critical' | string;
  description: string;
  lat?: number;
  lng?: number;
  status: 'open' | 'acknowledged' | 'resolved' | string;
  resolvedBy?: string;
  resolvedNote?: string;
  createdAt?: unknown;
}

export interface NotificationRecord {
  id: string;
  schoolId: string;
  type: string;
  title: string;
  body: string;
  recipientUids?: string[];
  tripId?: string | null;
  createdBy?: string;
  createdByName?: string;
  createdAt?: unknown;
}

export interface AuditLogRecord {
  logId: string;
  schoolId: string;
  actorUid: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export type FeePaymentMethod = 'cash' | 'upi' | 'bank' | 'card';
export type FeeStatus = 'paid' | 'partial' | 'unpaid';

export interface FeePaymentEntry {
  id: string;
  amount: number;
  date: string;
  method: FeePaymentMethod;
  transactionId?: string;
  note?: string;
  recordedBy?: string;
  recordedAt?: string;
}

export interface StudentFeeRecord {
  studentId: string;
  schoolId: string;
  totalFee: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate?: string;
  status: FeeStatus;
  payments: FeePaymentEntry[];
  updatedAt?: unknown;
}
