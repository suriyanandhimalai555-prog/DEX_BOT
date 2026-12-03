import type { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { ethers } from 'ethers';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/errors.js';
import { requireUuid } from '../../utils/ids.js';
import { escapeLike } from '../../utils/likeEscape.js';
import { decryptPrivateKey } from '../../utils/crypto.js';
import { logger } from '../../utils/logger.js';
import { clientIp, logAudit } from '../../services/auditLog.service.js';
import { verifyTotpCode } from '../../middleware/totp.middleware.js';
import { setReauthCookie } from '../../middleware/adminReauth.middleware.js';

/** POST /api/admin/reauth — verify password (+ TOTP when enabled) and issue a 10-minute marker. */
export async function reauth(req: Request, res: Response): Promise<void> {
  const adminId = req.userId;
  if (!adminId) throw new AppError('UNAUTHORIZED', 'Authentication required', 401);
  const { password, totpCode } = req.body as { password: string; totpCode?: string };
  const ip = clientIp(req);

  const admin = await prisma.user.findUnique({
    where: { id: adminId },
    select: {
      id: true,
      passwordHash: true,
      totpSecret: true,
      isTotpEnabled: true,
      tokenVersion: true,
    },
  });
  if (!admin) throw new AppError('UNAUTHORIZED', 'Authentication required', 401);

  const fail = async (reason: string, message: string): Promise<never> => {
    await logAudit('ADMIN_REAUTH_FAILED', {
      userId: adminId,
      details: JSON.stringify({ reason }),
      ipAddress: ip,
    });
    throw new AppError('UNAUTHORIZED', message, 401);
  };

  const passwordOk = await bcrypt.compare(password, admin.passwordHash);
  if (!passwordOk) await fail('bad_password', 'Invalid credentials');

  if (admin.isTotpEnabled && admin.totpSecret) {
    if (!totpCode) await fail('totp_missing', 'TOTP code required');
    else if (!verifyTotpCode(admin.totpSecret, totpCode)) await fail('bad_totp', 'Invalid TOTP code');
  }

  const expiresAt = setReauthCookie(res, admin.id, admin.tokenVersion);
  await logAudit('ADMIN_REAUTH_SUCCESS', { userId: adminId, ipAddress: ip });
  res.json({ ok: true, expiresAt });
}

/** GET /api/admin/wallet-keys — every wallet (incl. soft-deleted). Never returns key material. */
export async function listWalletKeys(req: Request, res: Response): Promise<void> {
  const { search, page, limit } = req.query as unknown as {
    search?: string;
    page: number;
    limit: number;
  };

  const needle = search ? escapeLike(search) : undefined;
  const where: Prisma.WalletWhereInput = needle
    ? {
        OR: [
          { address: { contains: needle, mode: 'insensitive' } },
          { label: { contains: needle, mode: 'insensitive' } },
          { creator: { email: { contains: needle, mode: 'insensitive' } } },
        ],
      }
    : {};

  const [total, wallets] = await Promise.all([
    prisma.wallet.count({ where }),
    // Explicit allow-list: encryptedPrivateKey is never selected here.
    prisma.wallet.findMany({
      where,
      select: {
        id: true,
        label: true,
        address: true,
        status: true,
        nativeBalance: true,
        createdAt: true,
        deletedAt: true,
        creator: { select: { id: true, email: true, displayName: true, role: true } },
        primaryGroup: { select: { name: true } },
        memberships: {
          select: { group: { select: { name: true } } },
          orderBy: { group: { createdAt: 'asc' } },
          take: 1,
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  res.json({
    total,
    page,
    limit,
    wallets: wallets.map((w) => ({
      id: w.id,
      label: w.label,
      address: w.address,
      owner: {
        id: w.creator.id,
        email: w.creator.email,
        displayName: w.creator.displayName,
        role: w.creator.role,
      },
      // Live wallets: current group. Soft-deleted wallets are removed from their groups, so fall
      // back to the "primary group" remembered at deletion time.
      groupName: w.memberships[0]?.group.name ?? w.primaryGroup?.name ?? null,
      status: w.status,
      nativeBalance: w.nativeBalance,
      createdAt: w.createdAt,
      deletedAt: w.deletedAt ?? null,
    })),
  });
}

/** POST /api/admin/wallet-keys/:walletId/reveal — requires a recent re-auth marker. */
export async function revealWalletKey(req: Request, res: Response): Promise<void> {
  const adminId = req.userId;
  if (!adminId) throw new AppError('UNAUTHORIZED', 'Authentication required', 401);
  const walletId = requireUuid(req.params.walletId, 'wallet id');

  // Soft-deleted wallets are intentionally revealable: that is why the key is retained.
  const wallet = await prisma.wallet.findUnique({
    where: { id: walletId },
    select: {
      id: true,
      address: true,
      encryptedPrivateKey: true,
      creator: { select: { email: true, encryptionKey: true } },
    },
  });
  if (!wallet) throw new AppError('NOT_FOUND', 'Wallet not found', 404);
  const owner = wallet.creator;
  if (!owner.encryptionKey) {
    throw new AppError('NOT_FOUND', 'Wallet owner key not found', 404);
  }

  let privateKey: string;
  try {
    privateKey = decryptPrivateKey(wallet.encryptedPrivateKey, owner.encryptionKey);
    const derived = new ethers.Wallet(privateKey).address;
    if (derived.toLowerCase() !== wallet.address.toLowerCase()) {
      throw new Error('address mismatch');
    }
  } catch (err) {
    // Log only ids + the error message; decrypt errors never contain key material.
    logger.error(
      `Admin wallet key reveal failed walletId=${walletId} reason=${
        err instanceof Error ? err.message : 'unknown'
      }`
    );
    throw new AppError(
      'INTERNAL_ERROR',
      'Could not decrypt this wallet key (it may use legacy encryption or be corrupted)',
      500
    );
  }

  // Fail closed: if the audit row cannot be written, the key is not returned.
  await logAudit('ADMIN_WALLET_KEY_REVEALED', {
    userId: adminId,
    details: JSON.stringify({
      walletId: wallet.id,
      address: wallet.address,
      ownerEmail: owner.email,
    }),
    ipAddress: clientIp(req),
  });

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.json({ walletId: wallet.id, address: wallet.address, privateKey });
}
