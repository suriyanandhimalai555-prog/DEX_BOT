import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as adminApi from '../../api/adminApi';
import type { UserRole } from '../../api/types';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { UsersTable } from '../../components/admin/UsersTable';
import { Input } from '../../components/ui/input';
import { Pager } from '../../components/ui/Pager';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';

const PAGE_SIZE = 25;
const selectCls =
  'h-9 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 text-sm text-[var(--text-primary)]';

export function AdminTraders(): JSX.Element {
  const [searchInput, setSearchInput] = useState('');
  const [role, setRole] = useState<UserRole | ''>('');
  const [status, setStatus] = useState<'' | 'active' | 'inactive'>('');
  const [page, setPage] = useState(1);
  const search = useDebouncedValue(searchInput.trim(), 300);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-users', 'list', search, role, status, page],
    queryFn: () =>
      adminApi.getAdminUsers({
        search,
        role: role || undefined,
        status: status || undefined,
        page,
        limit: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <PageWrapper title="Users">
      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Search by name or email"
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
          className="max-w-md"
        />
        <select
          aria-label="Filter by role"
          className={selectCls}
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
        <select
          aria-label="Filter by status"
          className={selectCls}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as '' | 'active' | 'inactive');
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <UsersTable
        users={data?.users ?? []}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
      />

      <Pager page={page} limit={PAGE_SIZE} total={data?.total ?? 0} noun="user" onPage={setPage} />
    </PageWrapper>
  );
}
