/**
 * SAFETY: tests may only ever talk to a LOCAL Postgres. The ambient DATABASE_URL (shell or any
 * .env file) is deliberately never read: the URL comes from TEST_DATABASE_URL or the default
 * local docker database below, and is rejected unless its host is localhost / 127.0.0.1.
 */
import { randomBytes } from 'node:crypto';

/** Local dev Postgres (docker container `dexbot-pg`, bound to 127.0.0.1 only). */
const DEFAULT_LOCAL_DATABASE_URL = 'postgresql://dexbot:dexbot@127.0.0.1:55433/dexbot';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const SCHEMA_RE = /^test_[0-9a-f]{16}$/;

export function assertLocalDatabaseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Refusing to run tests: DATABASE_URL is not a valid URL');
  }
  if (!/^postgres(ql)?:$/.test(url.protocol) || !LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(
      `Refusing to run tests against a non-local database (host "${url.hostname}"); only localhost / 127.0.0.1 is allowed`
    );
  }
  return url;
}

export function assertTestSchema(schema: string | null): string {
  if (!schema || !SCHEMA_RE.test(schema)) {
    throw new Error('Refusing to run tests: DATABASE_URL must use a per-run `test_<hex>` schema');
  }
  return schema;
}

/** A fresh per-run schema name appended to the LOCAL base URL. */
export function buildTestDatabaseUrl(): { url: string; schema: string } {
  const base = assertLocalDatabaseUrl(process.env.TEST_DATABASE_URL ?? DEFAULT_LOCAL_DATABASE_URL);
  const schema = `test_${randomBytes(8).toString('hex')}`;
  base.searchParams.set('schema', schema);
  return { url: base.toString(), schema };
}

/** Validates a final test URL (local host AND per-run schema) and returns the schema name. */
export function assertTestDatabaseUrl(raw: string): string {
  const url = assertLocalDatabaseUrl(raw);
  return assertTestSchema(url.searchParams.get('schema'));
}

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
  }
}
