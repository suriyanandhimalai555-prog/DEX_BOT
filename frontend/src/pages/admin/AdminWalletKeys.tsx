import { useQuery } from '@tanstack/react-query';
import { Copy, ExternalLink, KeyRound, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import * as adminApi from '../../api/adminApi';
import type { AdminWalletKeyRow } from '../../api/adminApi';
import { PageWrapper } from '../../components/layout/PageWrapper';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/apiError';

const PAGE_SIZE = 25;

async function copy(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch {
    toast.error('Copy failed');
  }
}

/** Password (+2FA) prompt, then the revealed key. The key lives only in this component's state. */
function RevealDialog({
  wallet,
  totpEnabled,
  onClose,
}: {
  wallet: AdminWalletKeyRow;
  totpEnabled: boolean;
  onClose: () => void;
}): JSX.Element {
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  // Wipe the key (and credentials) from memory when the dialog unmounts.
  useEffect(
    () => () => {
      setRevealedKey(null);
      setPassword('');
      setTotp('');
    },
    []
  );

  function close(): void {
    setRevealedKey(null);
    setPassword('');
    setTotp('');
    onClose();
  }

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminApi.adminReauth(password, totpEnabled ? totp : undefined);
      setPassword('');
      setTotp('');
      const res = await adminApi.revealWalletKey(wallet.id);
      setRevealedKey(res.privateKey);
    } catch (err) {
      setError(errorMessage(err, 'Could not reveal key'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 p-4">
      <Card className="w-full max-w-lg space-y-4 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-5">
        <div>
          <div className="text-lg font-semibold text-[var(--text-primary)]">
            {revealedKey ? 'Private key' : 'Confirm your identity'}
          </div>
          <p className="mt-1 break-all font-mono text-xs text-[var(--text-secondary)]">
            {wallet.owner.email} · {wallet.label} · {wallet.address}
          </p>
        </div>

        {revealedKey ? (
          <>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700">
              <div className="mb-1 inline-flex items-center gap-1 font-medium">
                <ShieldAlert className="h-3.5 w-3.5" />
                This view was logged
              </div>
              Your admin id, this wallet, its owner and your IP were written to the audit log. Do not
              share or store this key outside approved company procedures.
            </div>
            <div
              data-testid="revealed-private-key"
              className="break-all rounded-lg border border-[var(--border)] bg-[var(--bg-depth)] p-3 font-mono text-xs text-[var(--text-primary)]"
            >
              {revealedKey}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => void copy(revealedKey, 'Private key')}>
                <Copy className="mr-1 h-4 w-4" />
                Copy
              </Button>
              <Button type="button" onClick={close}>
                Close
              </Button>
            </div>
          </>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              Viewing a private key requires re-entering your password
              {totpEnabled ? ' and a 2FA code' : ''}. This action is recorded in the audit log.
            </p>
            <div>
              <label className="text-xs text-[var(--text-secondary)]">Your password</label>
              <Input
                type="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {totpEnabled && (
              <div>
                <label className="text-xs text-[var(--text-secondary)]">2FA code</label>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={totp}
                  onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
                />
              </div>
            )}
            {error && <div className="text-xs text-[var(--danger)]">{error}</div>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy || !password || (totpEnabled && totp.length !== 6)}
              >
                {busy ? 'Verifying…' : 'View key'}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}

export function AdminWalletKeys(): JSX.Element {
  const { user } = useAuth();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<AdminWalletKeyRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin-wallet-keys', search, page],
    queryFn: () => adminApi.getAdminWalletKeys({ search, page, limit: PAGE_SIZE }),
  });

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <PageWrapper title="Wallet keys">
      <Card className="flex items-start gap-2 border-amber-200 bg-amber-50 text-xs text-amber-700">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          Company records of every imported execution wallet, including ones users have deleted.
          Revealing a key needs your password{user?.isTotpEnabled ? ' and 2FA code' : ''} and is
          written to the audit log.
        </div>
      </Card>

      <Input
        placeholder="Search by address, label or owner email"
        value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)}
        className="max-w-md"
      />

      <Card className="overflow-hidden p-0">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs text-[var(--text-secondary)]">
              <th className="px-4 py-3">Owner</th>
              <th className="px-4 py-3">Label</th>
              <th className="px-4 py-3">Address</th>
              <th className="px-4 py-3">Group</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3 text-right">Key</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-[var(--text-muted)]">
                  Loading…
                </td>
              </tr>
            )}
            {isError && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-[var(--danger)]">
                  Failed to load wallets
                </td>
              </tr>
            )}
            {data?.wallets.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-[var(--text-muted)]">
                  No wallets found
                </td>
              </tr>
            )}
            {data?.wallets.map((w) => (
              <tr key={w.id} className="border-t border-[var(--border-subtle)]">
                <td className="px-4 py-3">
                  <div className="text-[var(--text-primary)]">{w.owner.displayName ?? '—'}</div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {w.owner.email ?? 'unknown'} · {w.owner.role ?? '—'}
                  </div>
                </td>
                <td className="px-4 py-3 font-medium text-[var(--text-primary)]">{w.label}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-secondary)]">
                    {w.address.slice(0, 8)}…{w.address.slice(-6)}
                    <button
                      type="button"
                      aria-label="Copy address"
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      onClick={() => void copy(w.address, 'Address')}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={`https://bscscan.com/address/${w.address}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="View on BscScan"
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </td>
                <td className="px-4 py-3 text-[var(--text-secondary)]">{w.groupName ?? '—'}</td>
                <td className="px-4 py-3">
                  {w.deletedAt ? (
                    <span
                      title={`Deleted ${new Date(w.deletedAt).toLocaleString()}`}
                      className="rounded-full border border-[var(--danger)] bg-[var(--danger-bg)] px-2 py-0.5 text-xs text-[var(--danger)]"
                    >
                      Deleted
                    </span>
                  ) : (
                    <span className="rounded-full border border-[var(--border)] bg-[var(--bg-depth)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
                      {w.status}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                  {new Date(w.createdAt).toLocaleDateString()}
                </td>
                <td className="px-4 py-3 text-right">
                  <Button type="button" variant="outline" className="text-xs" onClick={() => setTarget(w)}>
                    <KeyRound className="mr-1 h-3.5 w-3.5" />
                    View key
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
        <span>
          {data?.total ?? 0} wallet{data?.total === 1 ? '' : 's'} · page {page} of {totalPages}
        </span>
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>

      {target && (
        <RevealDialog
          key={target.id}
          wallet={target}
          totpEnabled={Boolean(user?.isTotpEnabled)}
          onClose={() => setTarget(null)}
        />
      )}
    </PageWrapper>
  );
}
