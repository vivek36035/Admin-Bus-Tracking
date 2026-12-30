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

export interface AuthenticatedStaff {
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
