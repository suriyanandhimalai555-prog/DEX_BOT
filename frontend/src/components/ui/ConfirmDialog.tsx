import type { ReactNode } from 'react';
import { Button } from './button';
import { Card } from './card';

export function ConfirmDialog({
  title,
  children,
  confirmLabel = 'Confirm',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 p-4"
    >
      <Card className="w-full max-w-md space-y-4 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-5">
        <div className="text-lg font-semibold text-[var(--text-primary)]">{title}</div>
        <div className="space-y-2 text-sm text-[var(--text-secondary)]">{children}</div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={danger ? 'danger' : 'default'}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
}
