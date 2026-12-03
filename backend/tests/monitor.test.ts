import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import type { IUser } from '../src/models/User.js';
import { getBotQueue } from '../src/services/scheduler.service.js';
import { socketAuth, type AuthableSocket } from '../src/socket/socketAuth.js';
import { authCookie, makeUser, resetDatabase } from './helpers.js';

const app = createApp();
const WBNB = process.env.WBNB_ADDRESS as string;
const TOKEN = '0x1111111111111111111111111111111111111111';
const TOKEN2 = '0x2222222222222222222222222222222222222222';
const WALLET_ADDR = '0x9999999999999999999999999999999999999abc';

let admin: IUser;
let trader: IUser;
let observer: IUser;
let walletId: string;
let botId: string;
let botRunId: string;

function botRow(createdBy: string, walletGroupId: string, name: string, status: 'active' | 'paused' | 'errored', failures = 0) {
  return {
    name,
    strategyType: 'volume_cycle' as const,
    chain: 'bsc' as const,
    dex: 'pancakeswap' as const,
    dexVersion: 'v2' as const,
    baseToken: TOKEN,
    quoteToken: WBNB,
    walletGroupId,
    amountMin: '1',
    amountMax: '2',
    intervalSeconds: 60,
    slippageBps: 100,
    gasPolicy: { mode: 'auto' },
    riskPolicy: { maxDailyNotionalUSD: 100, cooldownOnFailureSeconds: 60, maxConcurrentWallets: 1 },
    status,
    consecutiveFailures: failures,
    createdBy,
  };
}

function txRow(over: Record<string, unknown>) {
  return {
    botId,
    botRunId,
    walletId,
    walletAddress: WALLET_ADDR,
    chain: 'bsc' as const,
    dex: 'pancakeswap' as const,
    dexVersion: 'v2' as const,
    side: 'buy' as const,
    inputToken: WBNB,
    outputToken: TOKEN,
    inputAmount: '0',
    status: 'confirmed' as const,
    createdBy: trader.id,
    ...over,
  };
}

const get = (u: IUser | null, url: string) => {
  const r = request(app).get(url);
  return u ? r.set('Cookie', authCookie(u)) : r;
};

beforeAll(async () => {
  await resetDatabase();
  admin = await makeUser('secret-admin@test.local', 'admin');
  trader = await makeUser('secret-trader@test.local', 'trader', undefined, { displayName: 'Tina' });
  observer = await makeUser('secret-observer@test.local', 'observer');

  const group = await prisma.walletGroup.create({ data: { name: 'grp', createdBy: trader.id } });
  const alpha = await prisma.bot.create({ data: botRow(trader.id, group.id, 'alpha', 'active', 3) });
  await prisma.bot.createMany({
    data: [
      botRow(trader.id, group.id, 'beta', 'paused'),
      botRow(trader.id, group.id, 'gamma', 'errored'),
    ],
  });
  botId = alpha.id;
  botRunId = (
    await prisma.botRun.create({ data: { botId, triggeredAt: new Date(), startedAt: new Date() } })
  ).id;
  walletId = (
    await prisma.wallet.create({
      data: {
        label: 'w',
        address: WALLET_ADDR,
        encryptedPrivateKey: 'x:y:z:w',
        createdBy: trader.id,
        deletedAt: null,
      },
    })
  ).id;

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const yesterday = new Date(startOfDay.getTime() - 3600_000);
  await prisma.transaction.createMany({
    data: [
      // buy: WBNB in, 1 BNB -> counts 1.0
      txRow({ inputToken: WBNB.toLowerCase(), outputToken: TOKEN, inputAmount: '1000000000000000000' }),
      // sell: WBNB out (mixed case), 0.5 BNB -> counts 0.5
      txRow({
        side: 'sell',
        inputToken: TOKEN,
        outputToken: WBNB,
        inputAmount: '5000000',
        outputAmount: '500000000000000000',
      }),
      // sell with no outputAmount -> counts 0
      txRow({ side: 'sell', inputToken: TOKEN, outputToken: WBNB, inputAmount: '7000000000000000000' }),
      // token-in sell of 1e30 on a non-WBNB pair -> must not be counted as BNB
      txRow({
        side: 'sell',
        inputToken: TOKEN,
        outputToken: TOKEN2,
        inputAmount: '1000000000000000000000000000000',
      }),
      // failed tx -> excluded
      txRow({ status: 'failed', inputAmount: '9000000000000000000' }),
      // yesterday -> excluded
      txRow({ inputAmount: '4000000000000000000', createdAt: yesterday }),
    ],
  });
});

afterAll(async () => {
  await getBotQueue().close();
  await resetDatabase();
  await prisma.$disconnect();
});

describe('access control', () => {
  it('401 without auth, 403 for traders, 200 for observers and admins', async () => {
    for (const url of ['/api/monitor/stats', '/api/monitor/bots', '/api/monitor/users']) {
      expect((await get(null, url)).status, url).toBe(401);
      expect((await get(trader, url)).status, url).toBe(403);
      expect((await get(observer, url)).status, url).toBe(200);
      expect((await get(admin, url)).status, url).toBe(200);
    }
  });

  it('is read-only: write methods are 404', async () => {
    for (const url of ['/api/monitor/stats', '/api/monitor/bots', '/api/monitor/users', '/api/monitor']) {
      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        const res = await request(app)[method](url).set('Cookie', authCookie(admin)).send({});
        expect(res.status, `${method} ${url}`).toBe(404);
      }
    }
  });

  it('observers still get 403 on admin, wallets and bots APIs', async () => {
    for (const url of ['/api/admin/users', '/api/admin/stats', '/api/admin/bots', '/api/wallets', '/api/bots']) {
      expect((await get(observer, url)).status, url).toBe(403);
    }
  });
});

describe('no data leaks', () => {
  it('never exposes emails, wallet or token addresses or group ids to the monitor', async () => {
    const bodies: string[] = [];
    for (const u of [observer, admin]) {
      for (const url of ['/api/monitor/stats', '/api/monitor/bots', '/api/monitor/users']) {
        const res = await get(u, url).query({ limit: 100 });
        bodies.push(JSON.stringify(res.body));
      }
    }
    const blob = bodies.join('\n').toLowerCase();
    expect(blob).not.toContain('@test.local');
    expect(blob).not.toContain('email');
    expect(blob).not.toContain(WALLET_ADDR.toLowerCase());
    expect(blob).not.toContain(TOKEN);
    expect(blob).not.toContain(WBNB.toLowerCase());
    expect(blob).not.toMatch(/walletgroupid|passwordhash|totpsecret|encryptionkey|encryptedprivatekey|basetoken|quotetoken/);
  });
});

describe('GET /api/monitor/stats', () => {
  it('matches the PlatformStats contract and sums only the WBNB side of confirmed txs today', async () => {
    const res = await get(observer, '/api/monitor/stats');
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b.totalVolumeBNB).toBe('1.500000');
    expect(typeof b.totalVolumeUSD).toBe('string');
    expect(b.totalVolumeUSD).toMatch(/^\d+\.\d{2}$/);
    expect(new Date(b.volumeSince).toISOString()).toBe(b.volumeSince);
    expect(new Date(b.volumeSince).getUTCHours()).toBe(0);
    expect(b.totalPnlBNB).toBe('0');
    expect(b.bnbPrice).toHaveProperty('currentPriceUSD');
    expect(b.totalUsers).toBe(3);
    expect(b.activeUsers).toBe(3);
    expect(b.usersByRole).toEqual({ admin: 1, trader: 1, observer: 1 });
    expect(b.activeUsersByRole).toEqual({ admin: 1, trader: 1, observer: 1 });
    expect(b.totalTraders).toBe(1);
    expect(b.activeTraders).toBe(1);
    expect(b.totalBots).toBe(3);
    expect(b.activeBots).toBe(1);
    expect(b.botsByStatus).toEqual({ draft: 0, active: 1, paused: 1, stopped: 0, errored: 1 });
    expect(b.totalWallets).toBe(1);
    expect(b.pendingRequests).toBe(0);
  });

  it('admin /api/admin/stats returns the same contract', async () => {
    const a = await get(admin, '/api/admin/stats');
    const m = await get(admin, '/api/monitor/stats');
    expect(a.status).toBe(200);
    expect(a.body.totalVolumeBNB).toBe('1.500000');
    expect(Object.keys(a.body).sort()).toEqual(Object.keys(m.body).sort());
  });

  it('excludes soft-deleted wallets and counts inactive users separately', async () => {
    await prisma.wallet.updateMany({ data: { deletedAt: new Date() } });
    const inactive = await makeUser('inactive@test.local', 'trader', undefined, { isActive: false });
    const b = (await get(admin, '/api/monitor/stats')).body;
    expect(b.totalWallets).toBe(0);
    expect(b.totalUsers).toBe(4);
    expect(b.activeUsers).toBe(3);
    expect(b.totalTraders).toBe(2);
    expect(b.activeTraders).toBe(1);
    await prisma.user.delete({ where: { id: inactive.id } });
  });
});

describe('GET /api/monitor/bots', () => {
  it('returns the contract shape with owner id and displayName only', async () => {
    const res = await get(observer, '/api/monitor/bots');
    expect(res.body).toMatchObject({ total: 3, page: 1, limit: 25 });
    const bot = res.body.bots.find((x: { name: string }) => x.name === 'alpha');
    expect(Object.keys(bot).sort()).toEqual(
      [
        'consecutiveFailures',
        'createdAt',
        'dex',
        'dexVersion',
        'id',
        'name',
        'owner',
        'status',
        'strategyType',
      ].sort()
        .filter((k) => k !== 'lastRunAt')
    );
    expect(bot.owner).toEqual({ id: trader.id, displayName: 'Tina' });
    expect(bot.consecutiveFailures).toBe(3);
  });

  it('filters by status, pages, and validates input', async () => {
    const active = await get(observer, '/api/monitor/bots').query({ status: 'active' });
    expect(active.body.total).toBe(1);
    expect(active.body.bots[0].name).toBe('alpha');
    const paged = await get(observer, '/api/monitor/bots').query({ limit: 2, page: 2 });
    expect(paged.body.bots).toHaveLength(1);
    expect(paged.body.total).toBe(3);
    for (const q of [{ limit: 101 }, { status: 'nope' }, { page: 0 }]) {
      expect((await get(observer, '/api/monitor/bots').query(q)).status).toBe(400);
    }
  });
});

describe('GET /api/monitor/users', () => {
  it('returns the contract shape without emails', async () => {
    const res = await get(observer, '/api/monitor/users');
    expect(res.body).toMatchObject({ total: 3, page: 1, limit: 25 });
    const row = res.body.users.find((u: { id: string }) => u.id === trader.id);
    expect(Object.keys(row).sort()).toEqual(
      ['activeBotCount', 'botCount', 'createdAt', 'displayName', 'id', 'isActive', 'role'].sort()
    );
    expect(row).toMatchObject({ displayName: 'Tina', role: 'trader', isActive: true, botCount: 3, activeBotCount: 1 });
  });

  it('filters by role, pages, and validates input', async () => {
    const r = await get(observer, '/api/monitor/users').query({ role: 'observer' });
    expect(r.body.users.map((u: { role: string }) => u.role)).toEqual(['observer']);
    expect((await get(observer, '/api/monitor/users').query({ limit: 1, page: 3 })).body.users).toHaveLength(1);
    for (const q of [{ limit: 101 }, { role: 'root' }, { limit: 0 }]) {
      expect((await get(observer, '/api/monitor/users').query(q)).status).toBe(400);
    }
  });
});

describe('socketAuth', () => {
  function fakeSocket(opts: { token?: string; cookie?: string; bearer?: string } = {}): AuthableSocket {
    return {
      handshake: {
        headers: {
          cookie: opts.cookie,
          authorization: opts.bearer ? `Bearer ${opts.bearer}` : undefined,
        },
        auth: opts.token ? { token: opts.token } : {},
      },
      data: {},
    };
  }
  async function run(socket: AuthableSocket): Promise<Error | undefined> {
    return new Promise((resolve) => {
      void socketAuth(socket, (err) => resolve(err));
    });
  }
  const cookieToken = (u: IUser) => authCookie(u).split('=')[1];

  it('rejects when there is no token', async () => {
    const s = fakeSocket();
    expect((await run(s))?.message).toBe('Unauthorized');
    expect(s.data.userId).toBeUndefined();
  });

  it('accepts a valid token from auth, bearer header or accessToken cookie', async () => {
    const t = cookieToken(trader);
    for (const s of [
      fakeSocket({ token: t }),
      fakeSocket({ bearer: t }),
      fakeSocket({ cookie: `foo=bar; accessToken=${t}` }),
    ]) {
      expect(await run(s)).toBeUndefined();
      expect(s.data.userId).toBe(trader.id);
    }
  });

  it('rejects garbage and wrong-secret tokens', async () => {
    expect((await run(fakeSocket({ token: 'garbage' })))?.message).toBe('Unauthorized');
    const forged = jwt.sign({ sub: trader.id, tv: 0 }, 'some-other-secret-some-other-secret-1234');
    expect((await run(fakeSocket({ token: forged })))?.message).toBe('Unauthorized');
    // well-formed token for a user that does not exist
    const ghost = jwt.sign({ sub: randomUUID(), tv: 0 }, process.env.JWT_ACCESS_SECRET as string);
    expect((await run(fakeSocket({ token: ghost })))?.message).toBe('Unauthorized');
  });

  it('rejects a deactivated user and a stale tokenVersion', async () => {
    const u = await makeUser('sock@test.local', 'trader');
    const token = cookieToken(u);
    expect(await run(fakeSocket({ token }))).toBeUndefined();

    await prisma.user.update({ where: { id: u.id }, data: { tokenVersion: { increment: 1 } } });
    const stale = fakeSocket({ token });
    expect((await run(stale))?.message).toBe('Unauthorized');
    expect(stale.data.userId).toBeUndefined();

    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    const freshToken = cookieToken(fresh);
    expect(await run(fakeSocket({ token: freshToken }))).toBeUndefined();

    await prisma.user.update({ where: { id: u.id }, data: { isActive: false } });
    expect((await run(fakeSocket({ token: freshToken })))?.message).toBe('Unauthorized');
  });
});
