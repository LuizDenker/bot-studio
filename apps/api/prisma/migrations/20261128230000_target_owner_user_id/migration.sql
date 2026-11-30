-- Compatibilidade: destinos OAuth criados antes da Fase 0 não tinham o dono no config.
-- O worker passou a exigir esse escopo para limitar contas ao próprio usuário.
UPDATE "Target" AS t
SET "config" = COALESCE(t."config", '{}'::jsonb) || jsonb_build_object('ownerUserId', b."userId")
FROM "Bot" AS b
WHERE t."botId" = b."id"
  AND t."kind" IN ('YOUTUBE_PLAYLIST', 'SPOTIFY_PLAYLIST')
  AND (
    t."config" IS NULL
    OR (jsonb_typeof(t."config") = 'object' AND NOT t."config" ? 'ownerUserId')
  );
