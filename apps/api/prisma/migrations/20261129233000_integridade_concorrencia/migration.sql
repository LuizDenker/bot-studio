-- Etapa 2: integridade de dados e concorrência (execução local apenas).

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typname = 'RunStatus' AND e.enumlabel = 'LOCKED'
  ) THEN ALTER TYPE "RunStatus" ADD VALUE 'LOCKED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typname = 'RunStatus' AND e.enumlabel = 'DISABLED'
  ) THEN ALTER TYPE "RunStatus" ADD VALUE 'DISABLED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typname = 'RunStatus' AND e.enumlabel = 'QUOTA_PAUSED'
  ) THEN ALTER TYPE "RunStatus" ADD VALUE 'QUOTA_PAUSED'; END IF;
END $$;

-- ownerUserId passa a ser coluna real, com dono canônico em Bot.userId.
ALTER TABLE "Target" ADD COLUMN "ownerUserId" TEXT;

UPDATE "Target" AS t
SET "ownerUserId" = b."userId"
FROM "Bot" AS b
WHERE t."botId" = b."id";

UPDATE "Target" AS t
SET "config" = CASE
  WHEN t."config" IS NULL OR jsonb_typeof(t."config") = 'object'
    THEN COALESCE(t."config", '{}'::jsonb) || jsonb_build_object('ownerUserId', t."ownerUserId")
  ELSE jsonb_build_object('ownerUserId', t."ownerUserId")
END;

ALTER TABLE "Target" ALTER COLUMN "ownerUserId" SET NOT NULL;

ALTER TABLE "Target" ADD CONSTRAINT "Target_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX "Target_botId_idx";
CREATE INDEX "Target_botId_createdAt_id_idx" ON "Target"("botId", "createdAt", "id");
CREATE INDEX "Target_ownerUserId_createdAt_idx" ON "Target"("ownerUserId", "createdAt");

-- Item passa a ter dedupe escopado por dono: registros legados mantêm o fingerprint antigo.
ALTER TABLE "Item" ADD COLUMN "scopeKey" TEXT;
UPDATE "Item" SET "scopeKey" = "fingerprint";
ALTER TABLE "Item" ALTER COLUMN "scopeKey" SET NOT NULL;

DROP INDEX "Item_fingerprint_key";
CREATE UNIQUE INDEX "Item_scopeKey_key" ON "Item"("scopeKey");
CREATE INDEX "Item_fingerprint_idx" ON "Item"("fingerprint");
CREATE INDEX "Item_provider_externalId_idx" ON "Item"("provider", "externalId");
CREATE INDEX "Item_createdAt_id_idx" ON "Item"("createdAt" DESC, "id" DESC);

DROP INDEX "ItemOccurrence_targetId_idx";
CREATE INDEX "ItemOccurrence_targetId_itemId_idx" ON "ItemOccurrence"("targetId", "itemId");
CREATE INDEX "ItemOccurrence_status_createdAt_idx" ON "ItemOccurrence"("status", "createdAt");

-- Separa enfileiramento de início real e permite estados de skip no Run.
ALTER TABLE "Run" ADD COLUMN "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "Run" SET "queuedAt" = "startedAt" WHERE "startedAt" IS NOT NULL;
ALTER TABLE "Run" ALTER COLUMN "startedAt" DROP NOT NULL;

DROP INDEX "Run_botId_idx";
DROP INDEX "Run_ruleId_idx";
CREATE INDEX "Run_botId_queuedAt_id_idx" ON "Run"("botId", "queuedAt" DESC, "id" DESC);
CREATE INDEX "Run_ruleId_queuedAt_idx" ON "Run"("ruleId", "queuedAt");
CREATE INDEX "Run_status_queuedAt_idx" ON "Run"("status", "queuedAt");

-- Outbox: Run + evento + intenção de enqueue são gravados na mesma transação.
CREATE TABLE "RunOutbox" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "ruleId" TEXT NOT NULL,
  "trigger" "TriggerType" NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3),

  CONSTRAINT "RunOutbox_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RunOutbox_status_createdAt_idx" ON "RunOutbox"("status", "createdAt");
CREATE INDEX "RunOutbox_runId_idx" ON "RunOutbox"("runId");

ALTER TABLE "RunOutbox" ADD CONSTRAINT "RunOutbox_runId_fkey"
  FOREIGN KEY ("runId") REFERENCES "Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX "Bot_userId_idx";
CREATE INDEX "Bot_userId_createdAt_id_idx" ON "Bot"("userId", "createdAt" DESC, "id" DESC);

DROP INDEX "Rule_botId_idx";
CREATE INDEX "Rule_botId_createdAt_id_idx" ON "Rule"("botId", "createdAt", "id");

DROP INDEX "Subscription_botId_idx";
CREATE INDEX "Subscription_botId_createdAt_id_idx" ON "Subscription"("botId", "createdAt" DESC, "id" DESC);
CREATE INDEX "Subscription_botId_revoked_createdAt_idx" ON "Subscription"("botId", "revoked", "createdAt");

DROP INDEX "RunEvent_botId_createdAt_idx";
DROP INDEX "RunEvent_runId_createdAt_idx";
CREATE INDEX "RunEvent_botId_createdAt_id_idx" ON "RunEvent"("botId", "createdAt" DESC, "id" DESC);
CREATE INDEX "RunEvent_runId_createdAt_id_idx" ON "RunEvent"("runId", "createdAt", "id");
