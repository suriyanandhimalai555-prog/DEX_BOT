import type { Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { getEnv } from '../../config/env.js';
import { userPublicSelect, mapUser } from '../../db/mappers.js';
import type { UserRole } from '../../models/User.js';
import { AppError } from '../../utils/errors.js';
import { lockAdminChanges } from '../../utils/adminGuard.js';
import { requireUuid } from '../../utils/ids.js';
import { escapeLike } from '../../utils/likeEscape.js';
import { logger } from '../../utils/logger.js';
import { clientIp, logAudit } from '../../services/auditLog.service.js';
import * as authService from '../../services/auth.service.js';
import { bnbPriceService } from '../../services/bnbPrice.service.js';
import { cancelBotExecution } from '../../services/scheduler.service.js';
import { disconnectUserSockets, emitBotStatus } from '../../socket/txStream.js';

export interface ListUsersQuery {
  search?: string;
  role?: UserRole;
  status?: 'active' | 'inactive';
  page: number;
  limit: number;
}

type Tx = Prisma.TransactionClient;

async function assertUserExists(userId: string): Promise<void> {
  const found = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!found) throw new AppError('NOT_FOUND', 'User not found', 404);
}

async function isLastActiveAdmin(
  tx: Tx,
  user: { role: UserRole; isActive: boolean }
): Promise<boolean> {
  if (user.role !== 'admin' || !user.isActive) return false;
  const adminCount = await tx.user.count({ where: { role: 'admin', isActive: true } });
  return adminCount <= 1;
}

export async function listUsers(req: Request, res: Response): Promise<void> {
  const { search, role, status, page, limit } = req.query as unknown as ListUsersQuery;

  const needle = search ? escapeLike(search) : undefined;
  const where: Prisma.UserWhereInput = {
    ...(role ? { role } : {}),
    ...(status ? { isActive: status === 'active' } : {}),
    ...(needle
      ? {
          OR: [
            { email: { contains: needle, mode: 'insensitive' } },
            { displayName: { contains: needle, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        isActive: true,
        isTotpEnabled: true,
        tradeLimitUSD: true,
        tradeLimitBNB: true,
        createdAt: true,
      },
    }),
  ]);

  // Per-user counts for the current page in 3 batched queries (no N+1).
  const ids = users.map((u) => u.id);
  const [botGroups, walletGroups, pendingGroups] = await Promise.all([
    prisma.bot.groupBy({
      by: ['createdBy', 'status'],
      where: { createdBy: { in: ids } },
      _count: { _all: true },
    }),
    prisma.wallet.groupBy({
      by: ['createdBy'],
      where: { createdBy: { in: ids }, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.limitRequest.groupBy({
      by: ['userId'],
      where: { userId: { in: ids }, status: 'pending' },
      _count: { _all: true },
    }),
  ]);

  const botTotal = new Map<string, number>();
  const botActive = new Map<string, number>();
  for (const g of botGroups) {
    botTotal.set(g.createdBy, (botTotal.get(g.createdBy) ?? 0) + g._count._all);
    if (g.status === 'active') botActive.set(g.createdBy, g._count._all);
  }
  const walletTotal = new Map(walletGroups.map((g) => [g.createdBy, g._count._all]));
  const pendingTotal = new Map(pendingGroups.map((g) => [g.userId, g._count._all]));

  res.json({
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      isActive: u.isActive,
      isTotpEnabled: u.isTotpEnabled,
      tradeLimitUSD: u.tradeLimitUSD,
      tradeLimitBNB: u.tradeLimitBNB,
      walletCount: walletTotal.get(u.id) ?? 0,
      botCount: botTotal.get(u.id) ?? 0,
      activeBotCount: botActive.get(u.id) ?? 0,
      pendingRequestCount: pendingTotal.get(u.id) ?? 0,
      createdAt: u.createdAt,
    })),
    total,
    page,
    limit,
  });
}

export async function getUser(req: Request, res: Response): Promise<void> {
  const userId = requireUuid(req.params.userId, 'user id');
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: userPublicSelect,
  });
  if (!row) throw new AppError('NOT_FOUND', 'User not found', 404);

  const [requests, bots, totalTx, confirmedTx, walletCount] = await Promise.all([
    prisma.limitRequest.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    prisma.bot.findMany({
      where: { createdBy: userId },
      select: {
        id: true,
        name: true,
        strategyType: true,
        status: true,
        dex: true,
        dexVersion: true,
        lastRunAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.transaction.count({ where: { createdBy: userId } }),
    prisma.transaction.count({ where: { createdBy: userId, status: 'confirmed' } }),
    prisma.wallet.count({ where: { createdBy: userId, deletedAt: null } }),
  ]);

  res.json({
    user: authService.toSafeUser(mapUser(row)),
    limitRequests: requests.map((r) => ({
      id: r.id,
      userId: r.userId,
      requestedUSD: r.requestedUSD,
      currentUSD: r.currentUSD,
      reason: r.reason,
      status: r.status,
      adminNote: r.adminNote,
      reviewedBy: r.reviewedBy,
      reviewedAt: r.reviewedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    bots: bots.map((b) => ({
      id: b.id,
      name: b.name,
      strategyType: b.strategyType,
      status: b.status,
      dex: b.dex,
      dexVersion: b.dexVersion,
      // Optional in the API contract: omitted (not null) when the bot has never run.
      lastRunAt: b.lastRunAt ?? undefined,
      createdAt: b.createdAt,
    })),
    stats: {
      totalTx,
      confirmedTx,
      walletCount,
      botCount: bots.length,
      activeBotCount: bots.filter((b) => b.status === 'active').length,
    },
  });
}

export async function activateUser(req: Request, res: Response): Promise<void> {
  const userId = requireUuid(req.params.userId, 'user id');
  await assertUserExists(userId);
  const user = await prisma.user.update({
    where: { id: userId },
    data: { isActive: true },
    select: userPublicSelect,
  });
  await logAudit('USER_ACTIVATED', {
    userId: req.userId,
    details: JSON.stringify({ targetUserId: userId }),
    ipAddress: clientIp(req),
  });
  res.json({ user: authService.toSafeUser(mapUser(user)) });
}

export async function deactivateUser(req: Request, res: Response): Promise<void> {
  const userId = requireUuid(req.params.userId, 'user id');
  if (req.userId === userId) {
    // Checked before the lookup: an authenticated admin always exists, so this never hides a 404.
    throw new AppError('CONFLICT', 'You cannot deactivate your own account', 409);
  }

  const user = await prisma.$transaction(async (tx) => {
    await lockAdminChanges(tx);
    const target = await tx.user.findUnique({
      where: { id: userId },
      select: { role: true, isActive: true },
    });
    if (!target) throw new AppError('NOT_FOUND', 'User not found', 404);
    if (await isLastActiveAdmin(tx, target)) {
      throw new AppError('CONFLICT', 'Cannot deactivate the last active admin', 409);
    }
    return tx.user.update({
      where: { id: userId },
      data: { isActive: false, tokenVersion: { increment: 1 } },
      select: userPublicSelect,
    });
  });

  disconnectUserSockets(userId);
  await logAudit('USER_DEACTIVATED', {
    userId: req.userId,
    details: JSON.stringify({ targetUserId: userId }),
    ipAddress: clientIp(req),
  });
  res.json({ user: authService.toSafeUser(mapUser(user)) });
}

export async function setUserRole(req: Request, res: Response): Promise<void> {
  const userId = requireUuid(req.params.userId, 'user id');
  const { role } = req.body as { role: UserRole };

  if (req.userId === userId) {
    throw new AppError('CONFLICT', 'You cannot change your own role', 409);
  }

  const result = await prisma.$transaction(async (tx) => {
    await lockAdminChanges(tx);
    const target = await tx.user.findUnique({ where: { id: userId }, select: userPublicSelect });
    if (!target) throw new AppError('NOT_FOUND', 'User not found', 404);

    const previousRole = target.role;
    if (previousRole === role) {
      return { user: target, previousRole, changed: false, pausedBotIds: [] as string[] };
    }
    if (previousRole === 'admin' && (await isLastActiveAdmin(tx, target))) {
      throw new AppError('CONFLICT', 'Cannot demote the last admin', 409);
    }

    // Observers have no trading access: stop everything they own in the same transaction.
    let pausedBotIds: string[] = [];
    if (role === 'observer') {
      const active = await tx.bot.findMany({
        where: { createdBy: userId, status: 'active' },
        select: { id: true },
      });
      if (active.length > 0) {
        await tx.bot.updateMany({
          where: { id: { in: active.map((b) => b.id) }, status: 'active' },
          data: { status: 'paused' },
        });
      }
      pausedBotIds = active.map((b) => b.id);
    }

    // tokenVersion bump invalidates the user's access/refresh tokens and any admin re-auth marker.
    const user = await tx.user.update({
      where: { id: userId },
      data: { role, tokenVersion: { increment: 1 } },
      select: userPublicSelect,
    });
    return { user, previousRole, changed: true, pausedBotIds };
  });

  const safeUser = authService.toSafeUser(mapUser(result.user));
  if (!result.changed) {
    res.json({ user: safeUser, previousRole: result.previousRole, pausedBotCount: 0 });
    return;
  }

  // Side effects only after the DB change is committed. The worker already skips paused bots, so
  // a failed queue cancellation is logged rather than failing a role change that has happened.
  for (const botId of result.pausedBotIds) {
    try {
      await cancelBotExecution(botId);
    } catch (err) {
      logger.error(
        `Role change: failed to cancel queued jobs botId=${botId}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
    emitBotStatus(userId, botId, 'paused');
  }
  disconnectUserSockets(userId);

  const pausedBotCount = result.pausedBotIds.length;
  await logAudit('USER_ROLE_CHANGED', {
    userId: req.userId,
    details: JSON.stringify({
      targetUserId: userId,
      previousRole: result.previousRole,
      role,
      pausedBotCount,
    }),
    ipAddress: clientIp(req),
  });
  res.json({ user: safeUser, previousRole: result.previousRole, pausedBotCount });
}

export async function overrideUserLimit(req: Request, res: Response): Promise<void> {
  const userId = requireUuid(req.params.userId, 'user id');
  const { tradeLimitUSD } = req.body as { tradeLimitUSD: number };
  const { MAX_TRADE_LIMIT_USD } = getEnv();
  if (tradeLimitUSD <= 0 || tradeLimitUSD > MAX_TRADE_LIMIT_USD) {
    throw new AppError('VALIDATION_ERROR', `Limit must be between 0 and ${MAX_TRADE_LIMIT_USD}`, 400);
  }
  await assertUserExists(userId);
  // USD and the BNB equivalent are saved together so the trade cap (which reads BNB) takes effect.
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { tradeLimitUSD, tradeLimitBNB: bnbPriceService.usdToBnb(tradeLimitUSD) },
    select: userPublicSelect,
  });
  await logAudit('ADMIN_LIMIT_OVERRIDE', {
    userId: req.userId,
    details: JSON.stringify({ targetUserId: userId, tradeLimitUSD }),
    ipAddress: clientIp(req),
  });
  res.json({ user: authService.toSafeUser(mapUser(updated)) });
}
