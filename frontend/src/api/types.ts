export type UserRole = 'admin' | 'trader' | 'observer';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isTotpEnabled: boolean;
  isActive: boolean;
  tradeLimitUSD: number;
  tradeLimitBNB: number;
  telegramChatId?: string;
  createdAt?: string;
}

export interface LimitRequest {
  id: string;
  userId: string;
  userEmail?: string;
  userDisplayName?: string;
  requestedUSD: number;
  currentUSD: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  isTotpEnabled: boolean;
  tradeLimitUSD: number;
  tradeLimitBNB: number;
  walletCount: number;
  botCount: number;
  activeBotCount: number;
  pendingRequestCount: number;
  createdAt: string;
}

export interface AdminUsersPage {
  users: AdminUser[];
  total: number;
  page: number;
  limit: number;
}

export interface AdminUserBot {
  id: string;
  name: string;
  strategyType: string;
  status: string;
  dex: string;
  dexVersion: string;
  lastRunAt?: string;
  createdAt: string;
}

export interface AdminUserDetail {
  user: AuthUser;
  limitRequests: LimitRequest[];
  bots: AdminUserBot[];
  stats: {
    totalTx: number;
    confirmedTx: number;
    walletCount: number;
    botCount: number;
    activeBotCount: number;
  };
}

export interface SetRoleResult {
  user: AuthUser;
  previousRole: UserRole;
  pausedBotCount: number;
}

export interface PlatformStats {
  totalUsers: number;
  activeUsers: number;
  usersByRole: Record<UserRole, number>;
  activeUsersByRole: Record<UserRole, number>;
  totalTraders: number;
  activeTraders: number;
  totalBots: number;
  activeBots: number;
  botsByStatus: Record<'draft' | 'active' | 'paused' | 'stopped' | 'errored', number>;
  totalWallets: number;
  pendingRequests: number;
  totalVolumeBNB: string;
  totalVolumeUSD: string;
  volumeSince: string;
  totalPnlBNB: string;
  bnbPrice?: BnbPriceStatus;
}

export interface MonitorUserRow {
  id: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  botCount: number;
  activeBotCount: number;
  createdAt: string;
}

export interface MonitorBotRow {
  id: string;
  name: string;
  strategyType: string;
  status: string;
  dex: string;
  dexVersion: string;
  owner: { id: string; displayName: string };
  lastRunAt?: string;
  consecutiveFailures: number;
  createdAt: string;
}

export interface MonitorUsersPage {
  users: MonitorUserRow[];
  total: number;
  page: number;
  limit: number;
}

export interface MonitorBotsPage {
  bots: MonitorBotRow[];
  total: number;
  page: number;
  limit: number;
}

export interface BnbPriceStatus {
  currentPriceUSD: number;
  lastFetchAt: string | null;
  oneDollarInBNB: string;
  updatedAt?: string | null;
}

export type User = AuthUser;

export interface BotSummary {
  id: string;
  name: string;
  strategyType: string;
  dex?: string;
  dexVersion: string;
  dexLabel?: string;
  routerAddress?: string;
  status: string;
  lastRunAt?: string;
  consecutiveFailures: number;
}

export interface BotDetailRecord extends BotSummary {
  baseToken: string;
  quoteToken: string;
  walletGroupId: string;
  buyEnabled: boolean;
  sellEnabled: boolean;
  amountMin: string;
  amountMax: string;
  intervalSeconds: number;
  slippageBps: number;
  gasPolicy: { mode: string; maxGweiOverride?: number };
  riskPolicy: {
    cooldownOnFailureSeconds: number;
    maxDailyNotionalUSD: number;
    maxConcurrentWallets?: number;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface BotRunRow {
  id: string;
  status: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  successCount?: number;
  failureCount?: number;
}

export interface WalletRow {
  id: string;
  label: string;
  address: string;
  status: string;
  nativeBalance: string;
  dailySpentNotional: number;
  activeBotCount: number;
  lastExecutedAt?: string;
}

export interface TxRow {
  id: string;
  walletAddress: string;
  side: string;
  inputAmount: string;
  outputAmount?: string;
  status: string;
  txHash?: string;
  quotedPrice?: string;
  createdAt: string;
}
