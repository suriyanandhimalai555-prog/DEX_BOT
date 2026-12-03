import { NavLink } from 'react-router-dom';
import { ArrowLeft, Bot, LayoutDashboard, Settings, Users } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';

const links = [
  { to: '/monitor/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/monitor/bots', label: 'Bots', icon: Bot },
  { to: '/monitor/users', label: 'Users', icon: Users },
  { to: '/monitor/settings', label: 'Settings', icon: Settings },
];

export function MonitorSidebar(): JSX.Element {
  const { user } = useAuth();

  return (
    <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-surface)]">
      <div className="border-b border-[var(--border)] px-5 py-4">
        <div className="flex items-center gap-2">
          <div className="h-2.5 w-2.5 rounded-full bg-[var(--info)]" />
          <div className="text-lg font-semibold text-[var(--text-primary)]">DEX Bot</div>
        </div>
        <span className="mt-1 inline-block rounded bg-[var(--info-bg)] px-2 py-0.5 text-[10px] font-medium uppercase text-[var(--info)]">
          Monitor · read-only
        </span>
      </div>
      <nav className="mt-4 flex flex-1 flex-col gap-1 px-3">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn(
                'nav-link flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm',
                isActive
                  ? 'bg-[var(--info-bg)] font-medium text-[var(--info)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-depth)]'
              )
            }
          >
            <Icon className="h-4 w-4" />
            {label}
          </NavLink>
        ))}
        {user?.role === 'admin' && (
          <NavLink
            to="/admin/dashboard"
            className="nav-link mt-4 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-[var(--admin)] hover:bg-[var(--admin-bg)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to admin
          </NavLink>
        )}
      </nav>
    </aside>
  );
}
