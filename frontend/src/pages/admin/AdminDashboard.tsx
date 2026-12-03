import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bell, Bot, Eye, KeyRound, Terminal, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import * as adminApi from '../../api/adminApi';
import type { UserRole } from '../../api/types';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Pager } from '../../components/ui/Pager';
import { RequestCard } from '../../components/admin/RequestCard';
import { UsersTable } from '../../components/admin/UsersTable';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';

const PAGE_SIZE = 10;

function QuickLink({
  to,
  icon: Icon,
  label,
  hint,
}: {
  to: string;
  icon: LucideIcon;
  label: string;
  hint?: string;
}): JSX.Element {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-3 text-sm hover:bg-[var(--bg-depth)]"
    >
      <Icon className="h-4 w-4 text-[var(--admin)]" />
      <div>
        <div className="font-medium text-[var(--text-primary)]">{label}</div>
        {hint && <div className="text-xs text-[var(--text-muted)]">{hint}</div>}
      </div>
    </Link>
  );
}

export function AdminDashboard(): JSX.Element {
  const [searchInput, setSearchInput] = useState('');
  const [role, setRole] = useState<UserRole | ''>('');
  const [page, setPage] = useState(1);
  const search = useDebouncedValue(searchInput.trim(), 300);

  const { data: stats } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: adminApi.getPlatformStats,
  });
  const { data: requests } = useQuery({
    queryKey: ['admin-requests-pending'],
    queryFn: () => adminApi.getAdminRequests('pending'),
  });
  const users = useQuery({
    queryKey: ['admin-users', 'dashboard', search, role, page],
    queryFn: () =>
      adminApi.getAdminUsers({ search, role: role || undefined, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const pending = stats?.pendingRequests ?? 0;

  return (
    <PageWrapper title="Admin dashboard">
      <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Users</div>
          <div className="text-2xl font-semibold">{stats?.totalUsers ?? '—'}</div>
          <div className="text-xs text-[var(--text-secondary)]">
            {stats
              ? `${stats.usersByRole.admin} admin · ${stats.usersByRole.trader} trader · ${stats.usersByRole.observer} observer`
              : ' '}
          </div>
          <div className="text-xs text-[var(--text-muted)]">{stats?.activeUsers ?? 0} active</div>
        </Card>
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Bots</div>
          <div className="text-2xl font-semibold">
            {stats ? `${stats.activeBots}/${stats.totalBots}` : '—'}
          </div>
          <div className="text-xs text-[var(--text-secondary)]">active / total</div>
        </Card>
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Wallets</div>
          <div className="text-2xl font-semibold">{stats?.totalWallets ?? '—'}</div>
        </Card>
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Volume today (UTC)</div>
          <div className="text-2xl font-semibold">{stats?.totalVolumeBNB ?? '—'} BNB</div>
          <div className="text-xs">≈ ${stats?.totalVolumeUSD ?? '—'}</div>
        </Card>
        <Card className={pending > 0 ? 'border-red-300' : ''}>
          <div className="text-xs text-[var(--text-muted)]">Pending requests</div>
          <div className="text-2xl font-semibold text-red-600">{pending}</div>
          <Link to="/admin/requests" className="text-xs text-[var(--admin)]">
            Review now →
          </Link>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <QuickLink to="/admin/traders" icon={Users} label="Users" hint="Search, roles, limits" />
        <QuickLink
          to="/admin/requests"
          icon={Bell}
          label="Requests"
          hint={`${pending} pending`}
        />
        <QuickLink to="/admin/bots" icon={Bot} label="Bots" hint="All bots across users" />
        <QuickLink to="/admin/logs" icon={Terminal} label="Logs" hint="Audit trail" />
        <QuickLink
          to="/admin/wallet-keys"
          icon={KeyRound}
          label="Wallet Keys"
          hint="admin only · re-auth"
        />
        <QuickLink
          to="/monitor/dashboard"
          icon={Eye}
          label="Monitor view"
          hint="Read-only observer view"
        />
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">All users</h2>
          <Link to="/admin/traders" className="text-xs text-[var(--admin)]">
            View all →
          </Link>
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          <Input
            placeholder="Search by name or email"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            className="max-w-xs"
          />
          <select
            aria-label="Filter by role"
            className="h-9 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 text-sm text-[var(--text-primary)]"
            value={role}
            onChange={(e) => {
              setRole(e.target.value as UserRole | '');
              setPage(1);
            }}
          >
            <option value="">All roles</option>
            <option value="admin">Admin</option>
            <option value="trader">Trader</option>
            <option value="observer">Observer</option>
          </select>
        </div>
        <UsersTable
          users={users.data?.users ?? []}
          isLoading={users.isLoading}
          isError={users.isError}
          onRetry={() => void users.refetch()}
        />
        <div className="mt-3">
          <Pager
            page={page}
            limit={PAGE_SIZE}
            total={users.data?.total ?? 0}
            noun="user"
            onPage={setPage}
          />
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-medium">Pending limit requests</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {requests?.requests.slice(0, 5).map((r) => (
            <RequestCard key={r.id} request={r} compact />
          ))}
        </div>
        {!requests?.requests.length && (
          <p className="text-sm text-[var(--text-muted)]">No pending requests</p>
        )}
      </div>
    </PageWrapper>
  );
}
