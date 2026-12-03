/**
 * Test environment. Runs before any app module is imported (so the app's Prisma singleton, which
 * reads DATABASE_URL on construction, only ever sees the local per-run test schema).
 *
 * SAFETY: dotenv does not override variables that are already set, so everything the app requires
 * is set explicitly here and backend/.env (which may point at a real database) is never used.
 */
import { inject } from 'vitest';
import { assertTestDatabaseUrl } from './testDb.js';

const databaseUrl = inject('testDatabaseUrl');
assertTestDatabaseUrl(databaseUrl); // throws unless host is localhost/127.0.0.1 and schema is test_<hex>

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = databaseUrl;
process.env.REDIS_URL = 'redis://localhost:6379/15';
process.env.RUN_EXECUTION_WORKER = 'false';
// No reverse proxy in front of supertest: X-Forwarded-For must be ignored (spoofing test).
process.env.TRUST_PROXY_HOPS = '0';
delete process.env.ENABLE_DEBUG_ROUTES;
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret-0123456789';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret-0123456789';
process.env.ALCHEMY_BSC_MAINNET_URL = 'http://127.0.0.1:1/mainnet';
process.env.ALCHEMY_BSC_TESTNET_URL = 'http://127.0.0.1:1/testnet';
process.env.TELEGRAM_BOT_TOKEN = 'test-telegram-token';
process.env.PANCAKE_V2_ROUTER = '0x10ED43C718714eb63d5aA57B78B54704E256024E';
process.env.PANCAKE_V3_ROUTER = '0x13f4EA83D0bd40E75C8222255bc855a974568Dd4';
process.env.PANCAKE_V3_QUOTER = '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997';
process.env.WBNB_ADDRESS = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';

if (!/^redis:\/\/(localhost|127\.0\.0\.1)[:/]/.test(process.env.REDIS_URL)) {
  throw new Error('Refusing to run tests against a non-local Redis');
}
