import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { getAdminAuth, getAdminDb, isFirebaseAdminReady } from '../config/firebaseAdmin';
import { isAdminStaffRole, type AuthenticatedStaff, type UserRole } from '../types/models';

declare global {
  namespace Express {
    interface Request {
      staff?: AuthenticatedStaff;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!isFirebaseAdminReady()) {
    res.status(503).json({
      error: 'Firebase Admin SDK is not configured on the server yet.',
    });
    return;
  }

  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }

  const idToken = header.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Empty Authorization token.' });
    return;
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    let role: unknown = decoded.role;
    let displayName = decoded.name || decoded.email || 'Admin User';
    let schoolId = (typeof decoded.schoolId === 'string' && decoded.schoolId) || env.schoolId;

    // Fallback to Firestore users/{uid} when custom claims are not yet set (matches blueprint).
    const userDoc = await getAdminDb().collection('users').doc(decoded.uid).get();
    if (userDoc.exists) {
      const data = userDoc.data() ?? {};
      if (data.active === false) {
        res.status(403).json({ error: 'This account has been deactivated.' });
        return;
      }
      // Prefer Firestore authoritative role so demotions take effect immediately
      // even before the existing JWT custom claim expires.
      if (typeof data.role === 'string' && data.role.trim()) {
        role = data.role;
      }
      if (typeof data.displayName === 'string' && data.displayName.trim()) {
        displayName = data.displayName;
      }
      if (typeof data.schoolId === 'string' && data.schoolId.trim()) {
        schoolId = data.schoolId;
      }
    }

    if (!isAdminStaffRole(role)) {
      res.status(403).json({
        error: 'Access denied. Only authorized school staff can access the Admin Panel.',
      });
      return;
    }

    req.staff = {
      uid: decoded.uid,
      email: decoded.email || '',
      displayName,
      role,
      schoolId,
    };
    next();
  } catch (err) {
    console.warn('[auth] Token verification failed:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const staff = req.staff;
    if (!staff) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(staff.role)) {
      res.status(403).json({
        error: `Insufficient permissions. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}
