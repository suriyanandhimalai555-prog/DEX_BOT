import type { Prisma } from '@prisma/client';

/**
 * Serialises every "could this remove the last active admin?" decision. Without it, two admins
 * demoting/deactivating each other concurrently would both count "2 admins" under READ COMMITTED
 * and both succeed, leaving none. The lock is transaction-scoped (released on commit/rollback), so
 * callers must take it inside `prisma.$transaction` before counting.
 */
export async function lockAdminChanges(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('dexbot:admin-role-guard'))`;
}
