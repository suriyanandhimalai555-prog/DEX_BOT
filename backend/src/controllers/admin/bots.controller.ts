import type { Request, Response } from 'express';
import { prisma } from '../../config/prisma.js';

export async function listAllBots(_req: Request, res: Response): Promise<void> {
  // Single query: owners are joined, not looked up per bot.
  const bots = await prisma.bot.findMany({
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      name: true,
      strategyType: true,
      status: true,
      dex: true,
      dexVersion: true,
      createdBy: true,
      lastRunAt: true,
      createdAt: true,
      creator: { select: { email: true, displayName: true } },
    },
  });
  res.json({
    bots: bots.map((b) => ({
      id: b.id,
      name: b.name,
      strategyType: b.strategyType,
      status: b.status,
      dex: b.dex,
      dexVersion: b.dexVersion,
      createdBy: b.createdBy,
      ownerEmail: b.creator.email,
      ownerName: b.creator.displayName,
      lastRunAt: b.lastRunAt ?? undefined,
      createdAt: b.createdAt,
    })),
  });
}
