import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import * as adminApi from '../../api/adminApi';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { RoleBadge } from '../../components/ui/RoleBadge';
import { StatusBadge } from '../../components/transactions/StatusBadge';
import { RequestCard } from '../../components/admin/RequestCard';
import { RoleSelect } from '../../components/admin/RoleSelect';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/apiError';

export function AdminTraderDetail(): JSX.Element {
  const { id } = useParams();
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [limitUsd, setLimitUsd] = useState('');
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  const { data: detail, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-user', id],
    queryFn: () => adminApi.getAdminUser(id!),
    enabled: Boolean(id),
  });

  const invalidateAfterChange = async (): Promise<void> => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['admin-user', id] }),
      qc.invalidateQueries({ queryKey: ['admin-users'] }),
      qc.invalidateQueries({ queryKey: ['admin-stats'] }),
      qc.invalidateQueries({ queryKey: ['admin-stats-header'] }),
    ]);
  };

  const override = useMutation({
    mutationFn: () => adminApi.overrideUserLimit(id!, Number(limitUsd)),
    onSuccess: async () => {
      toast.success('Limit updated');
      setLimitUsd('');
      await invalidateAfterChange();
    },
    onError: (err) => toast.error(errorMessage(err, 'Could not update limit')),
  });

  const toggleActive = useMutation({
    mutationFn: async () => {
      if (detail?.user.isActive) await adminApi.deactivateUser(id!);
      else await adminApi.activateUser(id!);
    },
    onSuccess: async () => {
      toast.success(detail?.user.isActive ? 'User deactivated' : 'User activated');
      setConfirmDeactivate(false);
      await invalidateAfterChange();
    },
    onError: (err) => {
      setConfirmDeactivate(false);
      toast.error(errorMessage(err, 'Could not update user status'));
    },
  });

  if (isError) {
    return (
      <PageWrapper title="User">
        <div className="rounded-lg border border-[var(--danger)]/40 bg-[var(--danger-bg)] p-4 text-sm">
          <p className="text-[var(--danger)]">Could not load this user.</p>
          <button
            type="button"
            className="mt-2 text-[var(--brand-dark)] underline"
            onClick={() => void refetch()}
          >
            Retry
          </button>
        </div>
      </PageWrapper>
    );
  }

  if (isLoading || !detail) {
    return (
      <PageWrapper title="User">
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      </PageWrapper>
    );
  }

  const u = detail.user;
  const isSelf = me?.id === u.id;

  return (
    <PageWrapper
      title={u.displayName}
      actions={
        <Link to="/admin/traders" className="text-xs text-[var(--admin)]">
          ← All users
        </Link>
      }
    >
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-[var(--text-muted)]">{u.email}</span>
          <RoleBadge role={u.role} />
          <span
            className={
              u.isActive
                ? 'rounded bg-[var(--brand-bg)] px-2 py-0.5 text-xs text-[var(--brand-dark)]'
                : 'rounded bg-[var(--danger-bg)] px-2 py-0.5 text-xs text-[var(--danger)]'
            }
          >
            {u.isActive ? 'active' : 'inactive'}
          </span>
        </div>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            Limit: ${u.tradeLimitUSD.toFixed(2)} = {u.tradeLimitBNB.toFixed(6)} BNB
          </div>
          <div>2FA: {u.isTotpEnabled ? 'enabled' : 'off'}</div>
          <div>Wallets: {detail.stats.walletCount}</div>
          <div>
            Bots: {detail.stats.activeBotCount} active / {detail.stats.botCount} total
          </div>
        </div>
        <div className="mt-2 text-sm">
          Trades: {detail.stats.confirmedTx} confirmed / {detail.stats.totalTx} total
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-[var(--text-muted)]">Role</span>
            <RoleSelect
              userId={u.id}
              displayName={u.displayName}
              role={u.role}
              activeBotCount={detail.stats.activeBotCount}
            />
          </div>
          {!isSelf &&
            (u.isActive ? (
              <Button
                type="button"
                variant="outline"
                className="text-[var(--danger)]"
                onClick={() => setConfirmDeactivate(true)}
              >
                Deactivate
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={toggleActive.isPending}
                onClick={() => toggleActive.mutate()}
              >
                Activate
              </Button>
            ))}
        </div>
      </Card>

      <Card className="mb-4">
        <div className="mb-2 font-medium">Override limit (USD)</div>
        <div className="flex gap-2">
          <Input
            type="number"
            min={0}
            value={limitUsd}
            onChange={(e) => setLimitUsd(e.target.value)}
          />
          <Button
            type="button"
            onClick={() => override.mutate()}
            disabled={!limitUsd || override.isPending}
          >
            Set limit
          </Button>
        </div>
      </Card>

      <h2 className="mb-2 text-sm font-medium">Bots</h2>
      <Card className="mb-4 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-[var(--text-muted)]">
              <th className="p-2">Name</th>
              <th className="p-2">Strategy</th>
              <th className="p-2">Status</th>
              <th className="p-2">DEX</th>
              <th className="p-2">Last run</th>
            </tr>
          </thead>
          <tbody>
            {detail.bots.length === 0 && (
              <tr>
                <td colSpan={5} className="p-4 text-center text-[var(--text-muted)]">
                  No bots
                </td>
              </tr>
            )}
            {detail.bots.map((b) => (
              <tr key={b.id} className="border-t border-[var(--border)]">
                <td className="p-2">{b.name}</td>
                <td className="p-2">{b.strategyType}</td>
                <td className="p-2">
                  <StatusBadge status={b.status} />
                </td>
                <td className="p-2">
                  {b.dex} {b.dexVersion}
                </td>
                <td className="p-2 text-xs text-[var(--text-secondary)]">
                  {b.lastRunAt ? new Date(b.lastRunAt).toLocaleString() : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <h2 className="mb-2 text-sm font-medium">Limit requests</h2>
      <div className="space-y-3">
        {detail.limitRequests.length === 0 && (
          <p className="text-sm text-[var(--text-muted)]">No limit requests</p>
        )}
        {detail.limitRequests.map((r) => (
          <RequestCard
            key={r.id}
            request={{
              ...r,
              userId: r.userId ?? u.id,
              userDisplayName: r.userDisplayName ?? u.displayName,
              userEmail: r.userEmail ?? u.email,
              updatedAt: r.updatedAt ?? r.createdAt,
            }}
          />
        ))}
      </div>

      {confirmDeactivate && (
        <ConfirmDialog
          title={`Deactivate ${u.displayName}?`}
          confirmLabel="Deactivate"
          danger
          busy={toggleActive.isPending}
          onCancel={() => setConfirmDeactivate(false)}
          onConfirm={() => toggleActive.mutate()}
        >
          <p>The user will be signed out and unable to log in until reactivated.</p>
        </ConfirmDialog>
      )}
    </PageWrapper>
  );
}
