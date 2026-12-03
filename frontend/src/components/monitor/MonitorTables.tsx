import type { MonitorBotRow, MonitorUserRow } from '../../api/types';
import { Card } from '../ui/card';
import { RoleBadge } from '../ui/RoleBadge';
import { StatusBadge } from '../transactions/StatusBadge';

function Body({
  colSpan,
  isLoading,
  isError,
  empty,
  emptyLabel,
  onRetry,
}: {
  colSpan: number;
  isLoading: boolean;
  isError: boolean;
  empty: boolean;
  emptyLabel: string;
  onRetry?: () => void;
}): JSX.Element | null {
  if (isLoading)
    return (
      <tr>
        <td colSpan={colSpan} className="px-3 py-6 text-center text-[var(--text-muted)]">
          Loading…
        </td>
      </tr>
    );
  if (isError)
    return (
      <tr>
        <td colSpan={colSpan} className="px-3 py-6 text-center text-[var(--danger)]">
          Could not load data.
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
    );
  if (empty)
    return (
      <tr>
        <td colSpan={colSpan} className="px-3 py-6 text-center text-[var(--text-muted)]">
          {emptyLabel}
        </td>
      </tr>
    );
  return null;
}

export function MonitorBotsTable({
  bots,
  isLoading,
  isError,
  onRetry,
}: {
  bots: MonitorBotRow[];
  isLoading: boolean;
  isError: boolean;
  onRetry?: () => void;
}): JSX.Element {
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--text-muted)]">
            <th className="px-3 py-3">Bot</th>
            <th className="px-3 py-3">Owner</th>
            <th className="px-3 py-3">Strategy</th>
            <th className="px-3 py-3">Status</th>
            <th className="px-3 py-3">DEX</th>
            <th className="px-3 py-3">Failures</th>
            <th className="px-3 py-3">Last run</th>
          </tr>
        </thead>
        <tbody>
          <Body
            colSpan={7}
            isLoading={isLoading}
            isError={isError}
            empty={bots.length === 0}
            emptyLabel="No bots found"
            onRetry={onRetry}
          />
          {bots.map((b) => (
            <tr key={b.id} className="border-t border-[var(--border)]">
              <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{b.name}</td>
              <td className="px-3 py-2">{b.owner.displayName}</td>
              <td className="px-3 py-2">{b.strategyType}</td>
              <td className="px-3 py-2">
                <StatusBadge status={b.status} />
              </td>
              <td className="px-3 py-2">
                {b.dex} {b.dexVersion}
              </td>
              <td className="px-3 py-2">{b.consecutiveFailures}</td>
              <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">
                {b.lastRunAt ? new Date(b.lastRunAt).toLocaleString() : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function MonitorUsersTable({
  users,
  isLoading,
  isError,
  onRetry,
}: {
  users: MonitorUserRow[];
  isLoading: boolean;
  isError: boolean;
  onRetry?: () => void;
}): JSX.Element {
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--text-muted)]">
            <th className="px-3 py-3">User</th>
            <th className="px-3 py-3">Role</th>
            <th className="px-3 py-3">Status</th>
            <th className="px-3 py-3">Bots (active/total)</th>
            <th className="px-3 py-3">Joined</th>
          </tr>
        </thead>
        <tbody>
          <Body
            colSpan={5}
            isLoading={isLoading}
            isError={isError}
            empty={users.length === 0}
            emptyLabel="No users found"
            onRetry={onRetry}
          />
          {users.map((u) => (
            <tr key={u.id} className="border-t border-[var(--border)]">
              <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{u.displayName}</td>
              <td className="px-3 py-2">
                <RoleBadge role={u.role} />
              </td>
              <td className="px-3 py-2 text-xs">{u.isActive ? 'active' : 'inactive'}</td>
              <td className="px-3 py-2">
                {u.activeBotCount}/{u.botCount}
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
