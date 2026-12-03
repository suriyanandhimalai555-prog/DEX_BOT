import type { Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';
import type { BotStatus } from '../models/Bot.js';
import type { UserRole } from '../models/User.js';
import { computePlatformStats } from '../services/platformStats.service.js';

/**
 * Read-only monitor for observers/admins. Every query uses an explicit `select` allow-list:
 * never emails, wallet/token addresses, walletGroupId or any secret.
 */

type Paging = { page: number; limit: number };

export async function monitorStats(_req: Request, res: Response): Promise<void> {
  res.json(await computePlatformStats());
}

export async function monitorBots(req: Request, res: Response): Promise<void> {
  const { status, page, limit } = req.query as unknown as Paging & { status?: BotStatus };
  const where: Prisma.BotWhereInput = status ? { status } : {};

  const [total, bots] = await Promise.all([
    prisma.bot.count({ where }),
    prisma.bot.findMany({
      where,
      select: {
        id: true,
        name: true,
        strategyType: true,
        status: true,
        dex: true,
        dexVersion: true,
        createdBy: true,
        lastRunAt: true,
        consecutiveFailures: true,
        createdAt: true,
        creator: { select: { displayName: true } },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  res.json({
    bots: bots.map((b) => ({
      id: b.id,
      name: b.name,
      strategyType: b.strategyType,
      status: b.status,
      dex: b.dex,
      dexVersion: b.dexVersion,
      owner: { id: b.createdBy, displayName: b.creator.displayName },
      lastRunAt: b.lastRunAt ?? undefined,
      consecutiveFailures: b.consecutiveFailures,
      createdAt: b.createdAt,
    })),
    total,
    page,
    limit,
  });
}

export async function monitorUsers(req: Request, res: Response): Promise<void> {
  const { role, page, limit } = req.query as unknown as Paging & { role?: UserRole };
  const where: Prisma.UserWhereInput = role ? { role } : {};

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: { id: true, displayName: true, role: true, isActive: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  const botGroups = await prisma.bot.groupBy({
    by: ['createdBy', 'status'],
    where: { createdBy: { in: users.map((u) => u.id) } },
    _count: { _all: true },
  });
  const botTotal = new Map<string, number>();
  const botActive = new Map<string, number>();
  for (const g of botGroups) {
    botTotal.set(g.createdBy, (botTotal.get(g.createdBy) ?? 0) + g._count._all);
    if (g.status === 'active') botActive.set(g.createdBy, g._count._all);
  }

  res.json({
    users: users.map((u) => ({
      id: u.id,
      displayName: u.displayName,
      role: u.role,
      isActive: u.isActive,
      botCount: botTotal.get(u.id) ?? 0,
      activeBotCount: botActive.get(u.id) ?? 0,
      createdAt: u.createdAt,
    })),
    total,
    page,
    limit,
  });
}
