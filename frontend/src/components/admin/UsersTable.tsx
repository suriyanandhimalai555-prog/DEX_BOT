import { Link } from 'react-router-dom';
import type { AdminUser } from '../../api/types';
import { Card } from '../ui/card';
import { RoleBadge } from '../ui/RoleBadge';
import { RoleSelect } from './RoleSelect';

export function UsersTable({
  users,
  editable = true,
  isLoading = false,
  isError = false,
  onRetry,
}: {
  users: AdminUser[];
  editable?: boolean;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
}): JSX.Element {
  const colSpan = 9;
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--text-muted)]">
            <th className="px-3 py-3">User</th>
            <th className="px-3 py-3">Role</th>
            <th className="px-3 py-3">Status</th>
            <th className="px-3 py-3">Wallets</th>
            <th className="px-3 py-3">Bots (active/total)</th>
            <th className="px-3 py-3">Limit</th>
            <th className="px-3 py-3">Pending</th>
            <th className="px-3 py-3">2FA</th>
            <th className="px-3 py-3">Joined</th>
          </tr>
        </thead>
        <tbody>
          {isLoading && (
            <tr>
              <td colSpan={colSpan} className="px-3 py-6 text-center text-[var(--text-muted)]">
                Loading…
              </td>
            </tr>
          )}
          {isError && (
            <tr>
              <td colSpan={colSpan} className="px-3 py-6 text-center text-[var(--danger)]">
                Could not load users.
                {onRetry && (
                  <button
                    type="button"
                    className="ml-2 text-[var(--brand-dark)] underline"
                    onClick={onRetry}
                  >
                    Retry
                  </button>
                )}
              </td>
            </tr>
          )}
          {!isLoading && !isError && users.length === 0 && (
            <tr>
              <td colSpan={colSpan} className="px-3 py-6 text-center text-[var(--text-muted)]">
                No users found
              </td>
            </tr>
          )}
          {users.map((u) => (
            <tr key={u.id} className="border-t border-[var(--border)]">
              <td className="px-3 py-2">
                <Link
                  to={`/admin/traders/${u.id}`}
                  className="font-medium text-[var(--admin)] hover:underline"
                >
                  {u.displayName}
                </Link>
                <div className="text-xs text-[var(--text-muted)]">{u.email}</div>
              </td>
              <td className="px-3 py-2">
                {editable ? (
                  <RoleSelect
                    userId={u.id}
                    displayName={u.displayName}
                    role={u.role}
                    activeBotCount={u.activeBotCount}
                  />
                ) : (
                  <RoleBadge role={u.role} />
                )}
              </td>
              <td className="px-3 py-2">
                <span
                  className={
                    u.isActive
                      ? 'rounded bg-[var(--brand-bg)] px-2 py-0.5 text-xs text-[var(--brand-dark)]'
                      : 'rounded bg-[var(--danger-bg)] px-2 py-0.5 text-xs text-[var(--danger)]'
                  }
                >
                  {u.isActive ? 'active' : 'inactive'}
                </span>
              </td>
              <td className="px-3 py-2">{u.walletCount}</td>
              <td className="px-3 py-2">
                {u.activeBotCount}/{u.botCount}
              </td>
              <td className="px-3 py-2">${u.tradeLimitUSD.toFixed(2)}</td>
              <td className="px-3 py-2">{u.pendingRequestCount}</td>
              <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">
                {u.isTotpEnabled ? 'on' : 'off'}
              </td>
              <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">
                {new Date(u.createdAt).toLocaleDateString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
