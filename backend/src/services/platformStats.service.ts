import { formatUnits } from 'ethers';
import { getEnv } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import type { BotStatus } from '../models/Bot.js';
import { bnbPriceService } from './bnbPrice.service.js';

export interface PlatformStats {
  totalUsers: number;
  activeUsers: number;
  usersByRole: { admin: number; trader: number; observer: number };
  activeUsersByRole: { admin: number; trader: number; observer: number };
  totalTraders: number;
  activeTraders: number;
  totalBots: number;
  activeBots: number;
  botsByStatus: Record<BotStatus, number>;
  totalWallets: number;
  pendingRequests: number;
  totalVolumeBNB: string;
  totalVolumeUSD: string;
  volumeSince: string;
  totalPnlBNB: string;
  bnbPrice: ReturnType<typeof bnbPriceService.getStatus>;
}

function safeBigInt(v: string | null | undefined): bigint {
  if (!v) return 0n;
  try {
    return BigInt(v);
  } catch {
    return 0n;
  }
}

export async function computePlatformStats(): Promise<PlatformStats> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const wbnb = getEnv().WBNB_ADDRESS.toLowerCase();

  const [userGroups, botGroups, totalWallets, pendingRequests, txs] = await Promise.all([
    prisma.user.groupBy({ by: ['role', 'isActive'], _count: { _all: true } }),
    prisma.bot.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.wallet.count({ where: { deletedAt: null } }),
    prisma.limitRequest.count({ where: { status: 'pending' } }),
    prisma.transaction.findMany({
      where: {
        status: 'confirmed',
        createdAt: { gte: since },
        // Only swaps that touch WBNB can contribute to BNB volume.
        OR: [
          { inputToken: { equals: wbnb, mode: 'insensitive' } },
          { outputToken: { equals: wbnb, mode: 'insensitive' } },
        ],
      },
      select: { inputToken: true, outputToken: true, inputAmount: true, outputAmount: true },
    }),
  ]);

  const usersByRole = { admin: 0, trader: 0, observer: 0 };
  const activeUsersByRole = { admin: 0, trader: 0, observer: 0 };
  let totalUsers = 0;
  let activeUsers = 0;
  for (const g of userGroups) {
    usersByRole[g.role] += g._count._all;
    totalUsers += g._count._all;
    if (g.isActive) {
      activeUsersByRole[g.role] += g._count._all;
      activeUsers += g._count._all;
    }
  }

  const botsByStatus: Record<BotStatus, number> = {
    draft: 0,
    active: 0,
    paused: 0,
    stopped: 0,
    errored: 0,
  };
  let totalBots = 0;
  for (const g of botGroups) {
    botsByStatus[g.status] += g._count._all;
    totalBots += g._count._all;
  }

  // Volume counts only the WBNB side of each swap so token amounts are never mixed in as BNB.
  let volumeWei = 0n;
  for (const t of txs) {
    if (t.inputToken.toLowerCase() === wbnb) {
      volumeWei += safeBigInt(t.inputAmount);
    } else if (t.outputToken.toLowerCase() === wbnb && t.outputAmount) {
      volumeWei += safeBigInt(t.outputAmount);
    }
  }
  const volumeBNB = Number(formatUnits(volumeWei, 18));
  const bnbPrice = bnbPriceService.getCurrentPrice();

  return {
    totalUsers,
    activeUsers,
    usersByRole,
    activeUsersByRole,
    totalTraders: usersByRole.trader,
    activeTraders: activeUsersByRole.trader,
    totalBots,
    activeBots: botsByStatus.active,
    botsByStatus,
    totalWallets,
    pendingRequests,
    totalVolumeBNB: volumeBNB.toFixed(6),
    totalVolumeUSD: (volumeBNB * bnbPrice).toFixed(2),
    volumeSince: since.toISOString(),
    totalPnlBNB: '0',
    bnbPrice: bnbPriceService.getStatus(),
  };
}
