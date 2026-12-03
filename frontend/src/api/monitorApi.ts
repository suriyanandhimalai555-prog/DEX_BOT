import { api } from './client';
import type { MonitorBotsPage, MonitorUsersPage, PlatformStats, UserRole } from './types';

export async function getMonitorStats(): Promise<PlatformStats> {
  const res = await api.get('/monitor/stats');
  return res.data;
}

export async function getMonitorBots(params: {
  status?: string;
  page?: number;
  limit?: number;
}): Promise<MonitorBotsPage> {
  const res = await api.get('/monitor/bots', {
    params: { ...params, status: params.status || undefined },
  });
  return res.data;
}

export async function getMonitorUsers(params: {
  role?: UserRole;
  page?: number;
  limit?: number;
}): Promise<MonitorUsersPage> {
  const res = await api.get('/monitor/users', {
    params: { ...params, role: params.role || undefined },
  });
  return res.data;
}
