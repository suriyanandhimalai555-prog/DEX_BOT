import type { UserRole } from '../api/types';

export function homePathFor(role: UserRole | undefined | null): string {
  if (role === 'admin') return '/admin/dashboard';
  if (role === 'observer') return '/monitor/dashboard';
  return '/trader/dashboard';
}
