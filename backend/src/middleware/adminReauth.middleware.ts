import { createHash } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export const REAUTH_COOKIE = 'adminReauth';
export const REAUTH_TTL_SECONDS = 10 * 60;
const REAUTH_PATH = '/api/admin';

/**
 * Dedicated signing secret for the re-auth marker. Derived (not reused as-is) so that a re-auth
 * token can never be accepted as an access token, which is verified with JWT_ACCESS_SECRET.
 */
function reauthSecret(): string {
  return createHash('sha256').update(`admin-reauth:${getEnv().JWT_ACCESS_SECRET}`).digest('hex');
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: REAUTH_PATH,
  };
}

/** Issue a 10-minute "recent re-auth" marker bound to the admin's id and tokenVersion. */
export function setReauthCookie(res: Response, userId: string, tokenVersion: number): Date {
  const token = jwt.sign({ sub: userId, tv: tokenVersion, purpose: 'admin-reauth' }, reauthSecret(), {
    expiresIn: REAUTH_TTL_SECONDS,
  });
  res.cookie(REAUTH_COOKIE, token, { ...cookieOptions(), maxAge: REAUTH_TTL_SECONDS * 1000 });
  return new Date(Date.now() + REAUTH_TTL_SECONDS * 1000);
}

export function clearReauthCookie(res: Response): void {
  res.clearCookie(REAUTH_COOKIE, cookieOptions());
}

/** Requires a valid re-auth marker for the current admin; otherwise 401 REAUTH_REQUIRED. */
export const requireRecentReauth: RequestHandler = (req, _res, next) => {
  const fail = () =>
    next(new AppError('REAUTH_REQUIRED', 'Recent re-authentication required', 401));
  const token = req.cookies?.[REAUTH_COOKIE] as string | undefined;
  if (!token || !req.user) {
    fail();
    return;
  }
  try {
    const payload = jwt.verify(token, reauthSecret()) as jwt.JwtPayload;
    if (
      payload.purpose !== 'admin-reauth' ||
      payload.sub !== req.user.id ||
      payload.tv !== req.user.tokenVersion
    ) {
      fail();
      return;
    }
    next();
  } catch {
    fail();
  }
};
