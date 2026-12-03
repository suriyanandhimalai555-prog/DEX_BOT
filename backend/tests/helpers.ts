import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import { expect } from 'vitest';
import { prisma } from '../src/config/prisma.js';
import { mapUser } from '../src/db/mappers.js';
import type { IUser, UserRole } from '../src/models/User.js';
import { signAccessToken } from '../src/services/auth.service.js';

export const TEST_PASSWORD = 'TestPass123';

/** Empties every table (all share one per-run schema; test files run one after another). */
export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "audit_logs", "limit_requests", "transactions", "bot_runs", "bots", ' +
      '"wallet_group_members", "wallet_groups", "wallets", "users" RESTART IDENTITY CASCADE'
  );
}

export async function makeUser(
  email: string,
  role: UserRole,
  password: string = TEST_PASSWORD,
  extra: Partial<Prisma.UserUncheckedCreateInput> = {}
): Promise<IUser> {
  const row = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 4),
      displayName: email.split('@')[0],
      role,
      isActive: true,
      ...extra,
    },
  });
  return mapUser(row);
}

/** Logs in through the real endpoint (subject to the 10/min auth limiter) and returns a cookie agent. */
export async function login(app: Express, email: string, password: string = TEST_PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return agent;
}

/** Cookie header value for a valid access token, signed exactly as auth.service does. Bypasses the auth limiter. */
export function authCookie(user: IUser): string {
  return `accessToken=${signAccessToken(user)}`;
}
