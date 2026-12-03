import { ethers } from 'ethers';
import speakeasy from 'speakeasy';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';
import type { IUser } from '../src/models/User.js';
import { getBotQueue } from '../src/services/scheduler.service.js';
import { login as loginHelper, makeUser, resetDatabase } from './helpers.js';

const app = createApp();

const ADMIN_PASSWORD = 'AdminPass123';
const TRADER_PASSWORD = 'TraderPass123';

let admin: IUser;
let trader: IUser;
let observer: IUser;
let adminAgent: ReturnType<typeof request.agent>;
let traderAgent: ReturnType<typeof request.agent>;
let observerAgent: ReturnType<typeof request.agent>;

const traderKey = ethers.Wallet.createRandom().privateKey;
const traderAddress = new ethers.Wallet(traderKey).address;
let walletId: string;

async function login(email: string, password: string) {
  return loginHelper(app, email, password);
}

beforeAll(async () => {
  await resetDatabase();
  admin = await makeUser('admin@test.local', 'admin', ADMIN_PASSWORD);
  trader = await makeUser('trader@test.local', 'trader', TRADER_PASSWORD);
  observer = await makeUser('observer@test.local', 'observer', TRADER_PASSWORD);
  adminAgent = await login('admin@test.local', ADMIN_PASSWORD);
  traderAgent = await login('trader@test.local', TRADER_PASSWORD);
  observerAgent = await login('observer@test.local', TRADER_PASSWORD);

  const imp = await traderAgent
    .post('/api/wallets/import')
    .send({ privateKey: traderKey, label: 'test wallet' });
  expect(imp.status).toBe(201);
  walletId = imp.body.wallet.id;
});

afterAll(async () => {
  await getBotQueue().close();
  await resetDatabase();
  await prisma.$disconnect();
});

describe('authorization', () => {
  it('rejects unauthenticated requests with 401', async () => {
    expect((await request(app).get('/api/admin/wallet-keys')).status).toBe(401);
  });

  it('gives traders and observers 403 on list, reauth and reveal', async () => {
    for (const agent of [traderAgent, observerAgent]) {
      expect((await agent.get('/api/admin/wallet-keys')).status).toBe(403);
      expect((await agent.post('/api/admin/reauth').send({ password: 'x' })).status).toBe(403);
      expect((await agent.post(`/api/admin/wallet-keys/${walletId}/reveal`)).status).toBe(403);
    }
  });
});

describe('observer role is restricted server-side', () => {
  it('gives observers 403 on wallets, bots and analytics (any method)', async () => {
    const calls: Array<[string, string]> = [
      ['get', '/api/wallets'],
      ['post', '/api/wallets/import'],
      ['delete', `/api/wallets/${walletId}`],
      ['get', '/api/wallets/groups'],
      ['get', '/api/bots'],
      ['post', '/api/bots'],
      ['get', '/api/analytics/summary'],
      ['get', '/api/analytics/transactions'],
    ];
    for (const [method, url] of calls) {
      const res = await (observerAgent as unknown as Record<string, (u: string) => request.Test>)[method](url);
      expect(res.status, `${method.toUpperCase()} ${url}`).toBe(403);
    }
    // the observer's attempt to import must not have created anything
    expect(await prisma.wallet.count({ where: { createdBy: observer.id } })).toBe(0);
  });

  it('still lets traders and admins through', async () => {
    expect((await traderAgent.get('/api/wallets')).status).toBe(200);
    expect((await adminAgent.get('/api/wallets')).status).toBe(200);
  });
});

describe('re-auth and reveal', () => {
  it('requires re-auth before reveal (401 REAUTH_REQUIRED)', async () => {
    const res = await adminAgent.post(`/api/admin/wallet-keys/${walletId}/reveal`);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('REAUTH_REQUIRED');
    expect(JSON.stringify(res.body)).not.toContain(traderKey);
  });

  it('rejects a wrong password and audits the failure', async () => {
    const res = await adminAgent.post('/api/admin/reauth').send({ password: 'WrongPass123' });
    expect(res.status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'ADMIN_REAUTH_FAILED', userId: admin.id } })).toBe(1);
    // still no marker
    expect((await adminAgent.post(`/api/admin/wallet-keys/${walletId}/reveal`)).status).toBe(401);
  });

  it('reveals the original key after re-auth, no-store, and writes an audit row', async () => {
    const re = await adminAgent.post('/api/admin/reauth').send({ password: ADMIN_PASSWORD });
    expect(re.status).toBe(200);

    const res = await adminAgent.post(`/api/admin/wallet-keys/${walletId}/reveal`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ walletId, address: traderAddress, privateKey: traderKey });

    const audit = await prisma.auditLog.findFirst({ where: { action: 'ADMIN_WALLET_KEY_REVEALED' } });
    expect(audit).toBeTruthy();
    expect(audit?.userId).toBe(admin.id);
    expect(audit?.ipAddress).toBeTruthy();
    const details = JSON.parse(audit?.details ?? '{}');
    expect(details).toEqual({ walletId, address: traderAddress, ownerEmail: 'trader@test.local' });
  });

  it('never stores key material in any audit row', async () => {
    const rows = await prisma.auditLog.findMany();
    const blob = JSON.stringify(rows);
    expect(blob).not.toContain(traderKey);
    expect(blob).not.toContain(traderKey.slice(2));
  });

  it('does not accept a re-auth marker issued to a different admin session', async () => {
    const other = await makeUser('admin2@test.local', 'admin', ADMIN_PASSWORD);
    const otherAgent = await login(other.email, ADMIN_PASSWORD);
    // admin2 has not re-authed: must not inherit admin1's marker
    expect((await otherAgent.post(`/api/admin/wallet-keys/${walletId}/reveal`)).status).toBe(401);
  });

  it('requires a valid TOTP code when the admin has 2FA enabled', async () => {
    const secret = speakeasy.generateSecret({ length: 20 }).base32;
    const a = await makeUser('admin-2fa@test.local', 'admin', ADMIN_PASSWORD);
    const agent = await login(a.email, ADMIN_PASSWORD);
    await prisma.user.update({ where: { id: a.id }, data: { totpSecret: secret, isTotpEnabled: true } });

    const noCode = await agent.post('/api/admin/reauth').send({ password: ADMIN_PASSWORD });
    expect(noCode.status).toBe(401);
    const bad = await agent
      .post('/api/admin/reauth')
      .send({ password: ADMIN_PASSWORD, totpCode: '000000' === speakeasy.totp({ secret, encoding: 'base32' }) ? '111111' : '000000' });
    expect(bad.status).toBe(401);
    expect((await agent.post(`/api/admin/wallet-keys/${walletId}/reveal`)).status).toBe(401);

    const ok = await agent
      .post('/api/admin/reauth')
      .send({ password: ADMIN_PASSWORD, totpCode: speakeasy.totp({ secret, encoding: 'base32' }) });
    expect(ok.status).toBe(200);
    expect((await agent.post(`/api/admin/wallet-keys/${walletId}/reveal`)).status).toBe(200);
  });

  it('rate-limits failed re-auth attempts (5/min)', async () => {
    const a = await makeUser('admin-rl@test.local', 'admin', ADMIN_PASSWORD);
    const agent = await login(a.email, ADMIN_PASSWORD);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await agent.post('/api/admin/reauth').send({ password: 'WrongPass123' })).status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
    // even the right password is throttled now
    expect((await agent.post('/api/admin/reauth').send({ password: ADMIN_PASSWORD })).status).toBe(429);
  });
});

describe('list', () => {
  it('lists wallets with owner info and no key material', async () => {
    const res = await adminAgent.get('/api/admin/wallet-keys');
    expect(res.status).toBe(200);
    const row = res.body.wallets.find((w: { id: string }) => w.id === walletId);
    expect(row.owner.email).toBe('trader@test.local');
    expect(row.address).toBe(traderAddress);
    expect(row.deletedAt).toBeNull();

    const blob = JSON.stringify(res.body);
    expect(blob).not.toContain(traderKey);
    expect(blob).not.toContain(traderKey.slice(2));
    expect(blob).not.toMatch(/encryptedPrivateKey|privateKey|encryptionKey/i);
  });

  it('searches by address, label and owner email', async () => {
    for (const q of [traderAddress.slice(0, 10), 'test wallet', 'trader@test']) {
      const res = await adminAgent.get('/api/admin/wallet-keys').query({ search: q });
      expect(res.body.wallets.some((w: { id: string }) => w.id === walletId)).toBe(true);
    }
    const none = await adminAgent.get('/api/admin/wallet-keys').query({ search: 'nobody-matches' });
    expect(none.body.total).toBe(0);
    // SQL LIKE wildcards in the search term are matched literally
    expect((await adminAgent.get('/api/admin/wallet-keys').query({ search: '%' })).body.total).toBe(0);
    expect((await adminAgent.get('/api/admin/wallet-keys').query({ search: 'test_wallet' })).body.total).toBe(0);
  });

  it('validates pagination input', async () => {
    expect((await adminAgent.get('/api/admin/wallet-keys').query({ limit: 1000 })).status).toBe(400);
  });
});

describe('soft delete', () => {
  it('hides a deleted wallet from the user but keeps it listed and revealable for admins', async () => {
    const del = await traderAgent.delete(`/api/wallets/${walletId}`);
    expect(del.status).toBe(204);

    // row still exists with its encrypted key
    const doc = await prisma.wallet.findUnique({
      where: { id: walletId },
      select: { deletedAt: true, encryptedPrivateKey: true },
    });
    expect(doc?.deletedAt).toBeTruthy();
    expect(doc?.encryptedPrivateKey).toBeTruthy();

    // user side: hidden from list, cannot be added to a group, cannot be deleted again
    const mine = await traderAgent.get('/api/wallets');
    expect(mine.body.wallets.some((w: { id: string }) => w.id === walletId)).toBe(false);
    const group = await traderAgent
      .post('/api/wallets/groups')
      .send({ name: 'g', walletIds: [walletId] });
    expect(group.status).toBe(403);
    expect((await traderAgent.delete(`/api/wallets/${walletId}`)).status).toBe(404);

    // admin side: still listed (marked deleted) and revealable
    const list = await adminAgent.get('/api/admin/wallet-keys');
    const row = list.body.wallets.find((w: { id: string }) => w.id === walletId);
    expect(row.deletedAt).toBeTruthy();

    await adminAgent.post('/api/admin/reauth').send({ password: ADMIN_PASSWORD });
    const reveal = await adminAgent.post(`/api/admin/wallet-keys/${walletId}/reveal`);
    expect(reveal.status).toBe(200);
    expect(reveal.body.privateKey).toBe(traderKey);
  });

  it('allows re-importing the same address after a soft delete', async () => {
    const again = await traderAgent
      .post('/api/wallets/import')
      .send({ privateKey: traderKey, label: 'reimported' });
    expect(again.status).toBe(201);
    expect(again.body.wallet.id).not.toBe(walletId);
    // and a duplicate of the live one is still a conflict
    const dup = await traderAgent
      .post('/api/wallets/import')
      .send({ privateKey: traderKey, label: 'dup' });
    expect(dup.status).toBe(409);
    // DB-level guarantee (partial unique index), independent of the controller's pre-check
    await expect(
      prisma.wallet.create({
        data: { label: 'x', address: traderAddress, encryptedPrivateKey: 'x:y:z:w', createdBy: trader.id },
      })
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('keeps wallets in groups out of reach once deleted (worker/bot query filter)', async () => {
    const fresh = ethers.Wallet.createRandom().privateKey;
    const imp = await traderAgent.post('/api/wallets/import').send({ privateKey: fresh, label: 'grouped' });
    const id = imp.body.wallet.id;
    const g = await traderAgent.post('/api/wallets/groups').send({ name: 'grp', walletIds: [id] });
    expect(g.status).toBe(201);
    await traderAgent.delete(`/api/wallets/${id}`);

    const groups = await traderAgent.get('/api/wallets/groups');
    const grp = groups.body.groups.find((x: { id: string }) => x.id === g.body.group.id);
    expect(grp.walletIds).not.toContain(id);
    // the membership row itself is gone, not just filtered out of the response
    expect(await prisma.walletGroupMember.count({ where: { walletId: id } })).toBe(0);

    // admin list still shows the wallet with its (former) group name
    const list = await adminAgent.get('/api/admin/wallet-keys').query({ search: 'grouped' });
    expect(list.body.wallets[0].deletedAt).toBeTruthy();
    expect(list.body.wallets[0].groupName).toBe('grp');

    // the execution worker's exact wallet filter excludes it even if a group still referenced it
    const visibleToBots = await prisma.wallet.findMany({
      where: {
        id: { in: [id] },
        createdBy: trader.id,
        status: 'active',
        deletedAt: null,
      },
    });
    expect(visibleToBots).toHaveLength(0);
  });
});

describe('hardening', () => {
  it('ignores a spoofed X-Forwarded-For in the audit log (no trusted proxy)', async () => {
    await adminAgent.post('/api/admin/reauth').send({ password: ADMIN_PASSWORD });
    const w = await prisma.wallet.findFirst({ where: { createdBy: trader.id } });
    const res = await adminAgent
      .post(`/api/admin/wallet-keys/${String(w?.id)}/reveal`)
      .set('X-Forwarded-For', '6.6.6.6');
    expect(res.status).toBe(200);
    const last = await prisma.auditLog.findFirst({
      where: { action: 'ADMIN_WALLET_KEY_REVEALED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(last?.ipAddress).toBeTruthy();
    expect(last?.ipAddress).not.toContain('6.6.6.6');
  });

  it('does not mount /api/debug unless explicitly enabled', async () => {
    expect((await adminAgent.get('/api/debug/queue-status')).status).toBe(404);
    expect((await traderAgent.get('/api/debug/queue-status')).status).toBe(404);
  });
});
