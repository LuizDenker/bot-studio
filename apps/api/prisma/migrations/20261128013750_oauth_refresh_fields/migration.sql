-- AlterTable
ALTER TABLE "OAuthAccount" ADD COLUMN     "refreshTokenIv" TEXT,
ADD COLUMN     "refreshTokenTag" TEXT;
