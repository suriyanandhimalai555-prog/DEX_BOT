-- Soft-delete wallets so encrypted keys are never lost when a user "deletes" a wallet.
ALTER TABLE "wallets" ADD COLUMN "deleted_at" TIMESTAMP(3);

-- A soft-deleted wallet may be re-imported, so (created_by, address) can no longer be globally unique.
DROP INDEX "wallets_created_by_address_key";
CREATE INDEX "wallets_created_by_address_idx" ON "wallets"("created_by", "address");
CREATE INDEX "wallets_created_by_deleted_at_idx" ON "wallets"("created_by", "deleted_at");

-- Still unique among live (non-deleted) wallets. Not representable in schema.prisma.
CREATE UNIQUE INDEX "wallets_created_by_address_active_key"
  ON "wallets"("created_by", "address")
  WHERE "deleted_at" IS NULL;
