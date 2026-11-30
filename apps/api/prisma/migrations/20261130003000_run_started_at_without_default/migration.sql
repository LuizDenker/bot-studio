-- Correção local da Etapa 2: `startedAt` deve ser nulo até o início real da execução.
-- A migração anterior tornou a coluna anulável, mas manteve o DEFAULT now() original.
ALTER TABLE "Run" ALTER COLUMN "startedAt" DROP DEFAULT;
