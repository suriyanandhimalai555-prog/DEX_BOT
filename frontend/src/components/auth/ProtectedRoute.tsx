import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { homePathFor } from '../../lib/roleHome';

export function ProtectedRoute({
  requiredRole,
}: {
  requiredRole?: 'admin' | 'trader' | 'monitor';
}): JSX.Element {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <div className="w-72 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-card)]">
          <div className="skeleton mb-4 h-4 w-32 rounded" />
          <div className="skeleton mb-2 h-8 w-40 rounded" />
          <div className="skeleton h-3 w-48 rounded" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  // Each gate redirects to the role's own home, which that role always passes -> no loops.
  if (requiredRole === 'admin' && user.role !== 'admin') {
    return <Navigate to={homePathFor(user.role)} replace />;
  }

  if (requiredRole === 'trader' && user.role === 'observer') {
    return <Navigate to={homePathFor(user.role)} replace />;
  }

  if (requiredRole === 'monitor' && user.role !== 'admin' && user.role !== 'observer') {
    return <Navigate to={homePathFor(user.role)} replace />;
  }

  return <Outlet />;
}

export function RootRedirect(): JSX.Element {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)]">
        <span className="text-sm text-[var(--text-muted)]">Loading…</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={homePathFor(user?.role)} replace />;
}
