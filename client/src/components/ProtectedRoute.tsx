import { Bus } from 'lucide-react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function ProtectedRoute() {
  const { staff, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#d2eefc]">
        <div className="page-enter text-center">
          <div className="h-14 w-14 mx-auto rounded-2xl bg-[#1E3A8A] text-[#F59E0B] flex items-center justify-center shadow-lg animate-pulse">
            <Bus className="h-7 w-7" />
          </div>
          <p className="mt-4 text-sm font-semibold text-ink-primary">BusTrack Admin</p>
          <p className="mt-1 text-xs text-ink-muted">Verifying staff access...</p>
          <div className="mt-4 h-1 w-32 mx-auto rounded-full bg-slate-300 overflow-hidden">
            <div className="h-full w-1/2 rounded-full bg-[#1E3A8A] animate-[shimmer_1.2s_ease-in-out_infinite]" />
          </div>
        </div>
      </div>
    );
  }

  if (!staff) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}
