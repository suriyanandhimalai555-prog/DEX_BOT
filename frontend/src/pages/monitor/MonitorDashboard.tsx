import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import * as monitorApi from '../../api/monitorApi';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { Card } from '../../components/ui/card';
import { MonitorBotsTable, MonitorUsersTable } from '../../components/monitor/MonitorTables';

const REFRESH_MS = 30_000;

export function MonitorDashboard(): JSX.Element {
  const stats = useQuery({
    queryKey: ['monitor-stats'],
    queryFn: monitorApi.getMonitorStats,
    refetchInterval: REFRESH_MS,
  });
  const bots = useQuery({
    queryKey: ['monitor-bots', 'recent'],
    queryFn: () => monitorApi.getMonitorBots({ page: 1, limit: 8 }),
    refetchInterval: REFRESH_MS,
  });
  const users = useQuery({
    queryKey: ['monitor-users', 'recent'],
    queryFn: () => monitorApi.getMonitorUsers({ page: 1, limit: 8 }),
    refetchInterval: REFRESH_MS,
  });

  const s = stats.data;

  return (
    <PageWrapper title="Platform monitor">
      {stats.isError && (
        <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-4 text-sm">
          <p className="text-[var(--danger)]">Could not load platform stats.</p>
          <button
            type="button"
            className="mt-2 text-[var(--brand-dark)] underline"
            onClick={() => void stats.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Users</div>
          <div className="text-2xl font-semibold">{s?.totalUsers ?? '—'}</div>
          <div className="text-xs text-[var(--text-secondary)]">
            {s
              ? `${s.usersByRole.admin} admin · ${s.usersByRole.trader} trader · ${s.usersByRole.observer} observer`
              : ' '}
          </div>
        </Card>
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Bots</div>
          <div className="text-2xl font-semibold">{s ? `${s.activeBots}/${s.totalBots}` : '—'}</div>
          <div className="text-xs text-[var(--text-secondary)]">
            {s ? `${s.botsByStatus.paused} paused · ${s.botsByStatus.errored} errored` : 'active / total'}
          </div>
        </Card>
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Wallets</div>
          <div className="text-2xl font-semibold">{s?.totalWallets ?? '—'}</div>
        </Card>
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Volume today (UTC)</div>
          <div className="text-2xl font-semibold">{s?.totalVolumeBNB ?? '—'} BNB</div>
          <div className="text-xs">≈ ${s?.totalVolumeUSD ?? '—'}</div>
        </Card>
        <Card>
          <div className="text-xs text-[var(--text-muted)]">Active users</div>
          <div className="text-2xl font-semibold">{s?.activeUsers ?? '—'}</div>
        </Card>
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium">Recent bots</h2>
          <Link to="/monitor/bots" className="text-xs text-[var(--info)]">
            View all →
          </Link>
        </div>
        <MonitorBotsTable
          bots={bots.data?.bots ?? []}
          isLoading={bots.isLoading}
          isError={bots.isError}
          onRetry={() => void bots.refetch()}
        />
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium">Users</h2>
          <Link to="/monitor/users" className="text-xs text-[var(--info)]">
            View all →
          </Link>
        </div>
        <MonitorUsersTable
          users={users.data?.users ?? []}
          isLoading={users.isLoading}
          isError={users.isError}
          onRetry={() => void users.refetch()}
        />
      </div>
    </PageWrapper>
  );
}
