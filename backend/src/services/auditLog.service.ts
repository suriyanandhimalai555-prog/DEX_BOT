import type { Request } from 'express';
import { prisma } from '../config/prisma.js';

export async function logAudit(
  action: string,
  options: {
    userId?: string;
    details?: string;
    ipAddress?: string;
  } = {}
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      userId: options.userId,
      action,
      details: options.details,
      ipAddress: options.ipAddress,
      createdAt: new Date(),
    },
  });
}

/**
 * Client IP as resolved by Express (honours the `trust proxy` setting). Never read
 * X-Forwarded-For directly: it is client-controlled unless it came through a trusted proxy.
 */
export function clientIp(req: Request): string | undefined {
  return req.ip ?? req.socket.remoteAddress;
}
