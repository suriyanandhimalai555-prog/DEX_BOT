import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as monitorApi from '../../api/monitorApi';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { MonitorBotsTable } from '../../components/monitor/MonitorTables';
import { Pager } from '../../components/ui/Pager';

const PAGE_SIZE = 25;
const STATUSES = ['', 'active', 'paused', 'stopped', 'errored', 'draft'] as const;

export function MonitorBots(): JSX.Element {
  const [status, setStatus] = useState<string>('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['monitor-bots', status, page],
    queryFn: () => monitorApi.getMonitorBots({ status, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  return (
    <PageWrapper title="Bots">
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <button
            key={s || 'all'}
            type="button"
            className={`rounded-lg border border-[var(--border)] px-3 py-1 text-sm capitalize ${
              status === s
                ? 'bg-[var(--info-bg)] font-medium text-[var(--info)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-depth)]'
            }`}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
          >
            {s || 'All'}
          </button>
        ))}
      </div>
      <MonitorBotsTable
        bots={data?.bots ?? []}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
      />
      <Pager page={page} limit={PAGE_SIZE} total={data?.total ?? 0} noun="bot" onPage={setPage} />
    </PageWrapper>
  );
}
