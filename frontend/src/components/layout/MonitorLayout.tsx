import { MonitorSidebar } from './MonitorSidebar';
import { PanelShell } from './PanelShell';
import { useAuth } from '../../context/AuthContext';

export function MonitorLayout(): JSX.Element {
  const { user, logout } = useAuth();

  return (
    <PanelShell
      sidebar={<MonitorSidebar />}
      showWalletControls={false}
      headerLeft={
        <div className="text-sm text-[var(--text-secondary)]">
          Read-only platform monitor · {user?.displayName}
        </div>
      }
      headerExtras={
        <span className="rounded bg-[var(--info-bg)] px-2 py-1 text-xs font-medium text-[var(--info)]">
          {user?.role === 'admin' ? 'ADMIN' : 'OBSERVER'}
        </span>
      }
      onLogout={() => void logout()}
    />
  );
}
