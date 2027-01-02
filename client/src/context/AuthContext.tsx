import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { auth, db, isFirebaseConfigured, SCHOOL_ID } from '../config/firebase';
import { apiRequest, ApiError } from '../services/api';
import { isAdminStaffRole, type StaffProfile } from '../types/models';

interface AuthContextValue {
  user: User | null;
  staff: StaffProfile | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function resolveStaffProfile(firebaseUser: User): Promise<StaffProfile> {
  // Prefer Express API verification (checks Admin SDK custom claims + Firestore user profile)
  try {
    const res = await apiRequest<{ staff: StaffProfile }>('/auth/me');
    return res.staff;
  } catch (apiErr) {
    // Never bypass explicit authentication/authorization denials from the server
    if (apiErr instanceof ApiError && (apiErr.status === 401 || apiErr.status === 403)) {
      throw apiErr;
    }
    // Fallback to direct Firebase claim + Firestore check when Express server isn't running
    const tokenResult = await firebaseUser.getIdTokenResult();
    let role: unknown = tokenResult.claims.role;
    let displayName = firebaseUser.displayName || firebaseUser.email || 'Admin User';
    let schoolId = (typeof tokenResult.claims.schoolId === 'string' && tokenResult.claims.schoolId) || SCHOOL_ID;

    if (db) {
      const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
      if (snap.exists()) {
        const data = snap.data();
        if (data.active === false) {
          throw new Error('This account has been deactivated.');
        }
        // Prefer authoritative Firestore role over potentially stale custom claim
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
    }

    if (!isAdminStaffRole(role)) {
      throw new Error('Access denied. Only authorized school staff can sign in.');
    }

    return {
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
      displayName,
      role,
      schoolId,
    };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    const firebaseAuth = auth;
    return onAuthStateChanged(firebaseAuth, async (firebaseUser) => {
      if (!firebaseUser) {
        setUser(null);
        setStaff(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const profile = await resolveStaffProfile(firebaseUser);
        setUser(firebaseUser);
        setStaff(profile);
        setError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to verify staff permissions.';
        setError(message);
        setUser(null);
        setStaff(null);
        await signOut(firebaseAuth).catch(() => undefined);
      } finally {
        setLoading(false);
      }
    });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    if (!auth) {
      throw new Error('Firebase is not configured. Fill in client/.env first.');
    }
    setError(null);
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    try {
      const profile = await resolveStaffProfile(cred.user);
      setUser(cred.user);
      setStaff(profile);
    } catch (err) {
      await signOut(auth);
      const message = err instanceof Error ? err.message : 'Access denied.';
      setError(message);
      throw new Error(message);
    }
  }, []);

  const logout = useCallback(async () => {
    if (auth) {
      await signOut(auth);
    }
    setUser(null);
    setStaff(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return (
    <AuthContext.Provider value={{ user, staff, loading, error, login, logout, clearError }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
