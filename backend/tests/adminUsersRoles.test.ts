import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import type { IUser } from '../src/models/User.js';
import { bnbPriceService } from '../src/services/bnbPrice.service.js';
import { getBotQueue } from '../src/services/scheduler.service.js';
import { lockAdminChanges } from '../src/utils/adminGuard.js';
import { authCookie, makeUser, resetDatabase } from './helpers.js';

const app = createApp();

let admin: IUser;
let admin2: IUser;
let trader: IUser;
let trader2: IUser;
let observer: IUser;
let traderGroupId: string;
let trader2GroupId: string;

function botRow(createdBy: string, walletGroupId: string, name: string, status: 'active' | 'draft' | 'paused') {
  return {
    name,
    strategyType: 'volume_cycle' as const,
    chain: 'bsc' as const,
    dex: 'pancakeswap' as const,
    dexVersion: 'v2' as const,
    baseToken: '0x0000000000000000000000000000000000000001',
    quoteToken: '0x0000000000000000000000000000000000000002',
    walletGroupId,
    amountMin: '1',
    amountMax: '2',
    intervalSeconds: 60,
    slippageBps: 100,
    gasPolicy: { mode: 'auto' },
    riskPolicy: { maxDailyNotionalUSD: 100, cooldownOnFailureSeconds: 60, maxConcurrentWallets: 1 },
    status,
    createdBy,
  };
}

function walletRow(createdBy: string, deletedAt: Date | null) {
  return {
    label: 'w',
    address: '0x' + randomBytes(20).toString('hex'),
    encryptedPrivateKey: 'x:y:z:w',
    createdBy,
    deletedAt,
  };
}

const as = (u: IUser) => ({ Cookie: authCookie(u) });
const get = (u: IUser, url: string) => request(app).get(url).set(as(u));
const patch = (u: IUser, url: string) => request(app).patch(url).set(as(u));
const post = (u: IUser, url: string) => request(app).post(url).set(as(u));

beforeAll(async () => {
  await resetDatabase();
  admin = await makeUser('admin@test.local', 'admin');
  admin2 = await makeUser('admin2@test.local', 'admin');
  trader = await makeUser('trader@test.local', 'trader', undefined, {
    displayName: 'Tracy Trader',
  });
  trader2 = await makeUser('other.person@test.local', 'trader');
  observer = await makeUser('observer@test.local', 'observer');

  // bots require a wallet group (FK)
  traderGroupId = (await prisma.walletGroup.create({ data: { name: 'g1', createdBy: trader.id } })).id;
  trader2GroupId = (await prisma.walletGroup.create({ data: { name: 'g2', createdBy: trader2.id } })).id;

  // trader: 2 active bots + 1 draft; trader2: 1 paused bot
  await prisma.bot.createMany({
    data: [
      botRow(trader.id, traderGroupId, 'a1', 'active'),
      botRow(trader.id, traderGroupId, 'a2', 'active'),
      botRow(trader.id, traderGroupId, 'd1', 'draft'),
      botRow(trader2.id, trader2GroupId, 'p1', 'paused'),
    ],
  });
  // trader: 2 live wallets + 1 soft-deleted
  await prisma.wallet.createMany({
    data: [walletRow(trader.id, null), walletRow(trader.id, null), walletRow(trader.id, new Date())],
  });
  await prisma.limitRequest.createMany({
    data: [
      { userId: trader.id, requestedUSD: 50, currentUSD: 1, reason: 'need more', status: 'pending' },
      { userId: trader.id, requestedUSD: 20, currentUSD: 1, reason: 'older', status: 'approved' },
    ],
  });
});

afterAll(async () => {
  await getBotQueue().close();
  await resetDatabase();
  await prisma.$disconnect();
});

describe('authorization', () => {
  it('401 without auth, 403 for traders and observers on every user route', async () => {
    expect((await request(app).get('/api/admin/users')).status).toBe(401);
    const id = trader.id;
    for (const u of [trader, observer]) {
      expect((await get(u, '/api/admin/users')).status).toBe(403);
      expect((await get(u, `/api/admin/users/${id}`)).status).toBe(403);
      expect((await patch(u, `/api/admin/users/${id}/role`).send({ role: 'admin' })).status).toBe(403);
      expect((await patch(u, `/api/admin/users/${id}/limit`).send({ tradeLimitUSD: 5 })).status).toBe(403);
      expect((await post(u, `/api/admin/users/${id}/deactivate`)).status).toBe(403);
      expect((await post(u, `/api/admin/users/${id}/activate`)).status).toBe(403);
    }
    // nothing changed
    expect((await prisma.user.findUnique({ where: { id: trader.id } }))?.role).toBe('trader');
  });
});

describe('list users', () => {
  it('returns correct counts, excludes soft-deleted wallets, and leaks no secrets', async () => {
    const res = await get(admin, '/api/admin/users').query({ limit: 100 });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(5);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(100);
    const row = res.body.users.find((u: { id: string }) => u.id === trader.id);
    expect(row).toMatchObject({
      email: 'trader@test.local',
      displayName: 'Tracy Trader',
      role: 'trader',
      isActive: true,
      isTotpEnabled: false,
      walletCount: 2,
      botCount: 3,
      activeBotCount: 2,
      pendingRequestCount: 1,
    });
    expect(typeof row.tradeLimitUSD).toBe('number');
    expect(typeof row.tradeLimitBNB).toBe('number');
    const other = res.body.users.find((u: { id: string }) => u.id === trader2.id);
    expect(other).toMatchObject({ walletCount: 0, botCount: 1, activeBotCount: 0, pendingRequestCount: 0 });

    const blob = JSON.stringify(res.body);
    expect(blob).not.toMatch(/passwordHash|totpSecret|encryptionKey|encryptedPrivateKey|tokenVersion/);
  });

  it('searches by email and displayName (wildcards literal), filters by role/status, pages', async () => {
    const byName = await get(admin, '/api/admin/users').query({ search: 'tracy' });
    expect(byName.body.users.map((u: { email: string }) => u.email)).toEqual(['trader@test.local']);
    const byEmail = await get(admin, '/api/admin/users').query({ search: 'other.person' });
    expect(byEmail.body.total).toBe(1);
    // '.' must be literal, not a wildcard
    const literal = await get(admin, '/api/admin/users').query({ search: 'other.perso' });
    expect(literal.body.total).toBe(1);
    const wildcard = await get(admin, '/api/admin/users').query({ search: 'other.*' });
    expect(wildcard.body.total).toBe(0);
    // SQL LIKE wildcards must be literal too
    expect((await get(admin, '/api/admin/users').query({ search: '%' })).body.total).toBe(0);
    expect((await get(admin, '/api/admin/users').query({ search: 'other_person' })).body.total).toBe(0);
    // malformed regex must not 500
    expect((await get(admin, '/api/admin/users').query({ search: '(' })).status).toBe(200);

    const admins = await get(admin, '/api/admin/users').query({ role: 'admin' });
    expect(admins.body.total).toBe(2);
    const observers = await get(admin, '/api/admin/users').query({ role: 'observer' });
    expect(observers.body.users).toHaveLength(1);
    expect((await get(admin, '/api/admin/users').query({ status: 'inactive' })).body.total).toBe(0);
    expect((await get(admin, '/api/admin/users').query({ status: 'active' })).body.total).toBe(5);

    const p1 = await get(admin, '/api/admin/users').query({ limit: 2, page: 1 });
    const p3 = await get(admin, '/api/admin/users').query({ limit: 2, page: 3 });
    expect(p1.body.users).toHaveLength(2);
    expect(p3.body.users).toHaveLength(1);
    expect(p1.body.total).toBe(5);
  });

  it('validates query params (limit > 100, bad role/status/page)', async () => {
    for (const q of [{ limit: 101 }, { limit: 0 }, { page: 0 }, { role: 'root' }, { status: 'x' }]) {
      expect((await get(admin, '/api/admin/users').query(q)).status, JSON.stringify(q)).toBe(400);
    }
  });
});

describe('get user', () => {
  it('returns typed detail with limitRequests[].id, bots and stats', async () => {
    const res = await get(admin, `/api/admin/users/${trader.id}`);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('trader@test.local');
    expect(res.body.limitRequests).toHaveLength(2);
    for (const lr of res.body.limitRequests) {
      expect(typeof lr.id).toBe('string');
      expect(lr.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    }
    expect(res.body.bots).toHaveLength(3);
    for (const b of res.body.bots) {
      expect(typeof b.id).toBe('string');
      expect(b).toHaveProperty('name');
      expect(b).toHaveProperty('strategyType');
      expect(b).toHaveProperty('status');
      expect(b).toHaveProperty('dex');
      expect(b).toHaveProperty('dexVersion');
      expect(b).toHaveProperty('createdAt');
      expect(b).not.toHaveProperty('baseToken');
      expect(b).not.toHaveProperty('walletGroupId');
    }
    expect(res.body.stats).toEqual({
      totalTx: 0,
      confirmedTx: 0,
      walletCount: 2,
      botCount: 3,
      activeBotCount: 2,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|totpSecret|encryptionKey/);
  });

  it('400 for a malformed id and 404 for an unknown id (all :userId routes)', async () => {
    expect((await get(admin, '/api/admin/users/not-an-id')).status).toBe(400);
    expect((await post(admin, '/api/admin/users/not-an-id/activate')).status).toBe(400);
    expect((await post(admin, '/api/admin/users/not-an-id/deactivate')).status).toBe(400);
    expect((await patch(admin, '/api/admin/users/not-an-id/role').send({ role: 'trader' })).status).toBe(400);
    expect((await patch(admin, '/api/admin/users/not-an-id/limit').send({ tradeLimitUSD: 5 })).status).toBe(400);

    const missing = randomUUID();
    expect((await get(admin, `/api/admin/users/${missing}`)).status).toBe(404);
    expect((await post(admin, `/api/admin/users/${missing}/activate`)).status).toBe(404);
    expect((await post(admin, `/api/admin/users/${missing}/deactivate`)).status).toBe(404);
    expect((await patch(admin, `/api/admin/users/${missing}/role`).send({ role: 'trader' })).status).toBe(404);
    expect((await patch(admin, `/api/admin/users/${missing}/limit`).send({ tradeLimitUSD: 5 })).status).toBe(404);
  });
});

describe('role changes', () => {
  it('rejects an unknown role with 400 and changes nothing', async () => {
    const res = await patch(admin, `/api/admin/users/${trader2.id}/role`).send({ role: 'superuser' });
    expect(res.status).toBe(400);
    expect((await patch(admin, `/api/admin/users/${trader2.id}/role`).send({})).status).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: trader2.id } }))?.role).toBe('trader');
  });

  it('same role returns 200 with no audit entry and no tokenVersion bump', async () => {
    const before = await prisma.user.findUnique({ where: { id: trader2.id } });
    const auditsBefore = await prisma.auditLog.count({ where: { action: 'USER_ROLE_CHANGED' } });
    const res = await patch(admin, `/api/admin/users/${trader2.id}/role`).send({ role: 'trader' });
    expect(res.status).toBe(200);
    expect(res.body.previousRole).toBe('trader');
    expect(res.body.pausedBotCount).toBe(0);
    expect(res.body.user.role).toBe('trader');
    const after = await prisma.user.findUnique({ where: { id: trader2.id } });
    expect(after?.tokenVersion).toBe(before?.tokenVersion);
    expect(await prisma.auditLog.count({ where: { action: 'USER_ROLE_CHANGED' } })).toBe(auditsBefore);
  });

  it('409 when an admin changes or deactivates themselves', async () => {
    const r1 = await patch(admin, `/api/admin/users/${admin.id}/role`).send({ role: 'trader' });
    expect(r1.status).toBe(409);
    expect(r1.body.error).toBe('CONFLICT');
    expect((await post(admin, `/api/admin/users/${admin.id}/deactivate`)).status).toBe(409);
    const fresh = await prisma.user.findUnique({ where: { id: admin.id } });
    expect(fresh?.role).toBe('admin');
    expect(fresh?.isActive).toBe(true);
  });

  it('409 when the target is the last active admin (demote and deactivate)', async () => {
    // The actor must itself be an active admin, so the guard is only reachable through a race:
    // the actor passes authentication, then (while the request waits on the admin-change lock)
    // stops being an active admin, leaving the target as the only one. Reproduce that for real by
    // holding the controller's own advisory lock, firing the request, and deactivating the actor
    // before releasing the lock.
    async function raceLastAdmin(fire: () => Promise<request.Response>): Promise<request.Response> {
      let release!: () => void;
      let locked!: () => void;
      const released = new Promise<void>((r) => (release = r));
      const lockedP = new Promise<void>((r) => (locked = r));
      const holder = prisma.$transaction(
        async (tx) => {
          await lockAdminChanges(tx);
          locked();
          await released;
          await tx.user.update({ where: { id: admin.id }, data: { isActive: false } });
        },
        { timeout: 30_000 }
      );
      await lockedP;
      const pending = fire().then((r) => r);
      // wait until the request is parked on the lock
      for (let i = 0; i < 100; i++) {
        const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
        if (Number(n) > 0) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      release();
      await holder;
      return pending;
    }

    try {
      const demote = await raceLastAdmin(() =>
        patch(admin, `/api/admin/users/${admin2.id}/role`).send({ role: 'trader' })
      );
      expect(demote.status).toBe(409);
      await prisma.user.update({ where: { id: admin.id }, data: { isActive: true } });
      const deact = await raceLastAdmin(() => post(admin, `/api/admin/users/${admin2.id}/deactivate`));
      expect(deact.status).toBe(409);
    } finally {
      await prisma.user.update({ where: { id: admin.id }, data: { isActive: true } });
    }
    const fresh = await prisma.user.findUnique({ where: { id: admin2.id } });
    expect(fresh?.role).toBe('admin');
    expect(fresh?.isActive).toBe(true);
    expect(fresh?.tokenVersion).toBe(0);
  });

  it('trader -> observer pauses active bots, bumps tokenVersion, revokes sessions, audits', async () => {
    const oldCookie = authCookie(trader);
    expect((await request(app).get('/api/wallets').set('Cookie', oldCookie)).status).toBe(200);
    const tvBefore = (await prisma.user.findUnique({ where: { id: trader.id } }))?.tokenVersion ?? 0;

    const res = await patch(admin, `/api/admin/users/${trader.id}/role`).send({ role: 'observer' });
    expect(res.status).toBe(200);
    expect(res.body.previousRole).toBe('trader');
    expect(res.body.pausedBotCount).toBe(2);
    expect(res.body.user.role).toBe('observer');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|totpSecret|encryptionKey/);

    const bots = await prisma.bot.findMany({ where: { createdBy: trader.id }, orderBy: { name: 'asc' } });
    expect(bots.map((b) => [b.name, b.status])).toEqual([
      ['a1', 'paused'],
      ['a2', 'paused'],
      ['d1', 'draft'],
    ]);
    // other users' bots untouched
    expect((await prisma.bot.findFirst({ where: { createdBy: trader2.id } }))?.status).toBe('paused');

    const after = await prisma.user.findUnique({ where: { id: trader.id } });
    expect(after?.role).toBe('observer');
    expect(after?.tokenVersion).toBe(tvBefore + 1);

    // old session is dead
    expect((await request(app).get('/api/wallets').set('Cookie', oldCookie)).status).toBe(401);

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'USER_ROLE_CHANGED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.userId).toBe(admin.id);
    expect(JSON.parse(audit?.details ?? '{}')).toEqual({
      targetUserId: trader.id,
      previousRole: 'trader',
      role: 'observer',
      pausedBotCount: 2,
    });
  });

  it('promotes and demotes between admin and trader; bumps tokenVersion each time', async () => {
    const up = await patch(admin, `/api/admin/users/${trader2.id}/role`).send({ role: 'admin' });
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ previousRole: 'trader', pausedBotCount: 0 });
    expect((await prisma.user.findUnique({ where: { id: trader2.id } }))?.tokenVersion).toBe(1);
    const down = await patch(admin, `/api/admin/users/${trader2.id}/role`).send({ role: 'trader' });
    expect(down.status).toBe(200);
    expect(down.body.previousRole).toBe('admin');
    expect((await prisma.user.findUnique({ where: { id: trader2.id } }))?.tokenVersion).toBe(2);
  });
});

describe('deactivate / activate', () => {
  it('deactivates another user, kills their session, audits; activate restores', async () => {
    const victim = await makeUser('victim@test.local', 'trader');
    const cookie = authCookie(victim);
    expect((await request(app).get('/api/wallets').set('Cookie', cookie)).status).toBe(200);

    const res = await post(admin, `/api/admin/users/${victim.id}/deactivate`);
    expect(res.status).toBe(200);
    expect(res.body.user.isActive).toBe(false);
    expect((await request(app).get('/api/wallets').set('Cookie', cookie)).status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'USER_DEACTIVATED' } })).toBe(1);

    const act = await post(admin, `/api/admin/users/${victim.id}/activate`);
    expect(act.status).toBe(200);
    expect(act.body.user.isActive).toBe(true);
  });
});

describe('limit override', () => {
  it('persists tradeLimitUSD and the recomputed BNB value', async () => {
    const res = await patch(admin, `/api/admin/users/${trader2.id}/limit`).send({ tradeLimitUSD: 25 });
    expect(res.status).toBe(200);
    expect(res.body.user.tradeLimitUSD).toBe(25);
    const expectedBnb = bnbPriceService.usdToBnb(25);
    expect(res.body.user.tradeLimitBNB).toBeCloseTo(expectedBnb, 10);

    const saved = await prisma.user.findUnique({ where: { id: trader2.id } });
    expect(saved?.tradeLimitUSD).toBe(25);
    expect(saved?.tradeLimitBNB).toBeCloseTo(expectedBnb, 10);
    expect(await prisma.auditLog.count({ where: { action: 'ADMIN_LIMIT_OVERRIDE' } })).toBe(1);
  });

  it('rejects non-positive and over-max limits and does not save them', async () => {
    expect((await patch(admin, `/api/admin/users/${trader2.id}/limit`).send({ tradeLimitUSD: 0 })).status).toBe(400);
    expect((await patch(admin, `/api/admin/users/${trader2.id}/limit`).send({ tradeLimitUSD: 1e12 })).status).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: trader2.id } }))?.tradeLimitUSD).toBe(25);
  });
});
