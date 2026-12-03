/**
 * Runs once per `vitest run`: creates a fresh Postgres schema on the LOCAL database, applies every
 * migration to it (`prisma migrate deploy`, i.e. exactly what production runs), and drops it again
 * afterwards. Test files get the URL through vitest's provide/inject.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { PrismaClient } from '@prisma/client';
import type { GlobalSetupContext } from 'vitest/node';
import { assertTestDatabaseUrl, buildTestDatabaseUrl } from './testDb.js';

const require = createRequire(import.meta.url);
let databaseUrl: string | undefined;

export async function setup({ provide }: GlobalSetupContext): Promise<void> {
  const { url, schema } = buildTestDatabaseUrl();
  assertTestDatabaseUrl(url);
  databaseUrl = url;

  try {
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    });
  } catch (err) {
    const out = err as { stdout?: Buffer; stderr?: Buffer };
    // Never echo the connection string; Prisma output only mentions the schema name.
    throw new Error(
      `prisma migrate deploy failed for schema ${schema}:\n${out.stdout?.toString() ?? ''}\n${out.stderr?.toString() ?? ''}`
    );
  }

  provide('testDatabaseUrl', url);
}

export async function teardown(): Promise<void> {
  if (!databaseUrl) return;
  const schema = assertTestDatabaseUrl(databaseUrl); // re-validate before any destructive statement
  const client = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await client.$disconnect();
  }
}
