import type { RequestHandler } from 'express';
import speakeasy from 'speakeasy';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/errors.js';

/** Verifies a 6-digit TOTP code against a base32 secret (±1 step window). */
export function verifyTotpCode(secret: string, token: string): boolean {
  return speakeasy.totp.verify({ secret, encoding: 'base32', token, window: 1 });
}

/**
 * Requires authenticated user with 2FA enabled and valid totpCode in body.
 */
export const requireTotpForAction: RequestHandler = async (req, _res, next) => {
  const userId = req.userId;
  if (!userId) {
    next(new AppError('UNAUTHORIZED', 'Authentication required', 401));
    return;
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpSecret: true, isTotpEnabled: true },
  });
  if (!user) {
    next(new AppError('NOT_FOUND', 'User not found', 404));
    return;
  }
  if (!user.isTotpEnabled || !user.totpSecret) {
    next(new AppError('FORBIDDEN', 'Two-factor authentication must be enabled', 403));
    return;
  }
  const totpCode = (req.body as { totpCode?: string }).totpCode;
  if (!totpCode || typeof totpCode !== 'string') {
    next(new AppError('VALIDATION_ERROR', 'totpCode is required', 400));
    return;
  }
  const ok = verifyTotpCode(user.totpSecret, totpCode);
  if (!ok) {
    next(new AppError('FORBIDDEN', 'Invalid TOTP code', 403));
    return;
  }
  next();
};
