import { api } from './client';
import type {
  AdminUserDetail,
  AdminUsersPage,
  LimitRequest,
  PlatformStats,
  SetRoleResult,
  UserRole,
} from './types';

export interface AdminUsersParams {
  search?: string;
  role?: UserRole;
  status?: 'active' | 'inactive';
  page?: number;
  limit?: number;
}

export async function getAdminUsers(params: AdminUsersParams = {}): Promise<AdminUsersPage> {
  const res = await api.get('/admin/users', {
    params: { ...params, search: params.search || undefined },
  });
  return res.data;
}

export async function getAdminUser(userId: string): Promise<AdminUserDetail> {
  const res = await api.get(`/admin/users/${userId}`);
  return res.data;
}

export async function activateUser(userId: string): Promise<void> {
  await api.post(`/admin/users/${userId}/activate`);
}

export async function deactivateUser(userId: string): Promise<void> {
  await api.post(`/admin/users/${userId}/deactivate`);
}

export async function setUserRole(userId: string, role: UserRole): Promise<SetRoleResult> {
  const res = await api.patch(`/admin/users/${userId}/role`, { role });
  return res.data;
}

export async function overrideUserLimit(userId: string, tradeLimitUSD: number): Promise<void> {
  await api.patch(`/admin/users/${userId}/limit`, { tradeLimitUSD });
}

export async function getAdminRequests(status?: string): Promise<{ requests: LimitRequest[] }> {
  const res = await api.get('/admin/limit-requests', { params: status ? { status } : {} });
  return res.data;
}

export async function getPendingCount(): Promise<{ count: number }> {
  const res = await api.get('/admin/limit-requests/pending/count');
  return res.data;
}

export async function approveRequest(id: string, adminNote?: string): Promise<void> {
  await api.post(`/admin/limit-requests/${id}/approve`, { adminNote });
}

export async function rejectRequest(id: string, adminNote: string): Promise<void> {
  await api.post(`/admin/limit-requests/${id}/reject`, { adminNote });
}

export async function getPlatformStats(): Promise<PlatformStats> {
  const res = await api.get('/admin/stats');
  return res.data;
}

export async function getAdminBots(): Promise<{ bots: unknown[] }> {
  const res = await api.get('/admin/bots');
  return res.data;
}

export async function getAdminLogs(): Promise<unknown> {
  const res = await api.get('/admin/logs');
  return res.data;
}

export interface AdminWalletKeyRow {
  id: string;
  label: string;
  address: string;
  owner: { id: string; email: string | null; displayName: string | null; role: string | null };
  groupName: string | null;
  status: string;
  nativeBalance: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface AdminWalletKeysPage {
  total: number;
  page: number;
  limit: number;
  wallets: AdminWalletKeyRow[];
}

export async function getAdminWalletKeys(params: {
  search?: string;
  page: number;
  limit: number;
}): Promise<AdminWalletKeysPage> {
  const res = await api.get('/admin/wallet-keys', {
    params: { ...params, search: params.search || undefined },
  });
  return res.data;
}

/** Verifies the admin's password (+ TOTP when enabled); server sets a 10-minute re-auth cookie. */
export async function adminReauth(password: string, totpCode?: string): Promise<void> {
  await api.post('/admin/reauth', { password, totpCode: totpCode || undefined });
}

export async function revealWalletKey(
  walletId: string
): Promise<{ walletId: string; address: string; privateKey: string }> {
  const res = await api.post(`/admin/wallet-keys/${walletId}/reveal`);
  return res.data;
}
