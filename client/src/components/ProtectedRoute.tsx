import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function ProtectedRoute() {
  const { staff, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-bg">
        <div className="text-center">
          <div className="h-10 w-10 mx-auto rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
          <p className="mt-3 text-sm text-ink-secondary">Verifying staff access...</p>
        </div>
      </div>
    );
  }

  if (!staff) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}
