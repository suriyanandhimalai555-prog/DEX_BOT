import { cn } from '../../lib/utils';
import type { UserRole } from '../../api/types';

const styles: Record<UserRole, string> = {
  admin: 'bg-[var(--admin-bg)] text-[var(--admin)]',
  trader: 'bg-[var(--brand-bg)] text-[var(--brand-dark)]',
  observer: 'bg-[var(--info-bg)] text-[var(--info)]',
};

export function RoleBadge({ role }: { role: UserRole }): JSX.Element {
  return (
    <span className={cn('rounded px-2 py-0.5 text-xs font-medium capitalize', styles[role])}>
      {role}
    </span>
  );
}
