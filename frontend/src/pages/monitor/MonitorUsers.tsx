import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as monitorApi from '../../api/monitorApi';
import type { UserRole } from '../../api/types';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { MonitorUsersTable } from '../../components/monitor/MonitorTables';
import { Pager } from '../../components/ui/Pager';

const PAGE_SIZE = 25;

export function MonitorUsers(): JSX.Element {
  const [role, setRole] = useState<UserRole | ''>('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['monitor-users', role, page],
    queryFn: () =>
      monitorApi.getMonitorUsers({ role: role || undefined, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  return (
    <PageWrapper title="Users">
      <div>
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
      <MonitorUsersTable
        users={data?.users ?? []}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
      />
      <Pager page={page} limit={PAGE_SIZE} total={data?.total ?? 0} noun="user" onPage={setPage} />
    </PageWrapper>
  );
}
