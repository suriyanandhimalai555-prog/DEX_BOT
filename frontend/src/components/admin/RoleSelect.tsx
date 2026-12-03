import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import * as adminApi from '../../api/adminApi';
import type { UserRole } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/apiError';
import { ConfirmDialog } from '../ui/ConfirmDialog';

const ROLES: UserRole[] = ['admin', 'trader', 'observer'];

export function RoleSelect({
  userId,
  displayName,
  role,
  activeBotCount,
}: {
  userId: string;
  displayName: string;
  role: UserRole;
  activeBotCount?: number;
}): JSX.Element {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [pending, setPending] = useState<UserRole | null>(null);
  const isSelf = me?.id === userId;

  const mutation = useMutation({
    mutationFn: (next: UserRole) => adminApi.setUserRole(userId, next),
    onSuccess: async (res) => {
      if (res.previousRole === res.user.role) {
        toast.success(`${displayName} is already ${res.user.role}`);
      } else {
        toast.success(
          `${displayName} is now ${res.user.role}` +
            (res.pausedBotCount > 0 ? ` · ${res.pausedBotCount} bot(s) paused` : '')
        );
      }
      setPending(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin-users'] }),
        qc.invalidateQueries({ queryKey: ['admin-user'] }),
        qc.invalidateQueries({ queryKey: ['admin-stats'] }),
        qc.invalidateQueries({ queryKey: ['admin-stats-header'] }),
      ]);
    },
    onError: (err) => {
      toast.error(errorMessage(err, 'Could not change role'));
      setPending(null);
    },
  });

  return (
    <>
      <select
        aria-label={`Role for ${displayName}`}
        title={isSelf ? 'You cannot change your own role' : undefined}
        className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 text-xs capitalize text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-60"
        value={role}
        disabled={isSelf || mutation.isPending}
        onChange={(e) => {
          const next = e.target.value as UserRole;
          if (next !== role) setPending(next);
        }}
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      {pending && (
        <ConfirmDialog
          title={`Change role to ${pending}?`}
          confirmLabel="Change role"
          danger={pending === 'admin'}
          busy={mutation.isPending}
          onCancel={() => setPending(null)}
          onConfirm={() => mutation.mutate(pending)}
        >
          <p>
            {displayName}: <span className="capitalize">{role}</span> →{' '}
            <span className="font-medium capitalize text-[var(--text-primary)]">{pending}</span>
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>This signs the user out of all sessions.</li>
            {pending === 'admin' && (
              <li>Promoting to admin grants full access, including wallet-key reveal.</li>
            )}
            {pending === 'observer' && (
              <li>
                Changing to observer pauses their{' '}
                {activeBotCount !== undefined ? activeBotCount : 'active'} active bot
                {activeBotCount === 1 ? '' : 's'} and removes trading access.
              </li>
            )}
          </ul>
        </ConfirmDialog>
      )}
    </>
  );
}
