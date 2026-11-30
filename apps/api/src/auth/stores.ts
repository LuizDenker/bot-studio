import { Prisma, PrismaClient, Provider } from '@prisma/client';
import { prisma as defaultPrisma } from '../db';

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
}

export interface SessionStore {
  create(input: SessionRecord): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<void>;
}

/** Providers com conta OAuth persistível (YouTube e Spotify). */
export type ConnectionProvider = 'YOUTUBE' | 'SPOTIFY';

export interface OAuthAccountRecord {
  id: string;
  userId: string;
  provider: ConnectionProvider;
  providerUserId: string | null;
  accessToken: string;
  accessTokenIv: string;
  accessTokenTag: string;
  refreshToken: string | null;
  refreshTokenIv: string | null;
  refreshTokenTag: string | null;
  scopes: string[];
  expiresAt: Date | null;
  createdAt: Date;
}

export type NewOAuthAccount = Omit<OAuthAccountRecord, 'createdAt' | 'id'> & { id?: string };

export interface OAuthAccountStore {
  upsert(input: NewOAuthAccount): Promise<OAuthAccountRecord>;
  find(userId: string, provider: ConnectionProvider): Promise<OAuthAccountRecord | null>;
  findOwnedById(
    userId: string,
    provider: ConnectionProvider,
    accountId: string,
  ): Promise<OAuthAccountRecord | null>;
  listByUser(userId: string): Promise<OAuthAccountRecord[]>;
  delete(userId: string, provider: ConnectionProvider): Promise<void>;
}

function toOAuthRecord(
  row: Prisma.OAuthAccountGetPayload<object>,
): OAuthAccountRecord {
  return {
    id: row.id,
    userId: row.userId,
    provider: row.provider as ConnectionProvider,
    providerUserId: row.providerUserId,
    accessToken: row.accessToken,
    accessTokenIv: row.tokenIv,
    accessTokenTag: row.tokenTag,
    refreshToken: row.refreshToken,
    refreshTokenIv: row.refreshTokenIv,
    refreshTokenTag: row.refreshTokenTag,
    scopes: row.scopes,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

export function createPrismaSessionStore(db: PrismaClient = defaultPrisma): SessionStore {
  return {
    async create(input) {
      await db.session.create({
        data: {
          tokenHash: input.tokenHash,
          userId: input.userId,
          expiresAt: input.expiresAt,
        },
      });
    },
    async findByTokenHash(tokenHash) {
      const row = await db.session.findUnique({ where: { tokenHash } });
      if (!row) return null;
      return { tokenHash: row.tokenHash, userId: row.userId, expiresAt: row.expiresAt };
    },
    async deleteByTokenHash(tokenHash) {
      await db.session.deleteMany({ where: { tokenHash } });
    },
    async deleteAllForUser(userId) {
      await db.session.deleteMany({ where: { userId } });
    },
  };
}

export function createPrismaOAuthAccountStore(
  db: PrismaClient = defaultPrisma,
): OAuthAccountStore {
  return {
    async upsert(input) {
      const data = {
        providerUserId: input.providerUserId,
        accessToken: input.accessToken,
        tokenIv: input.accessTokenIv,
        tokenTag: input.accessTokenTag,
        refreshToken: input.refreshToken,
        refreshTokenIv: input.refreshTokenIv,
        refreshTokenTag: input.refreshTokenTag,
        scopes: { set: input.scopes },
        expiresAt: input.expiresAt,
      };
      const row = await db.oAuthAccount.upsert({
        where: { userId_provider: { userId: input.userId, provider: input.provider as Provider } },
        update: data,
        create: { userId: input.userId, provider: input.provider as Provider, ...data },
      });
      return toOAuthRecord(row);
    },
    async find(userId, provider) {
      const row = await db.oAuthAccount.findUnique({
        where: { userId_provider: { userId, provider: provider as Provider } },
      });
      return row ? toOAuthRecord(row) : null;
    },
    async findOwnedById(userId, provider, accountId) {
      const row = await db.oAuthAccount.findFirst({
        where: { id: accountId, userId, provider: provider as Provider },
      });
      return row ? toOAuthRecord(row) : null;
    },
    async listByUser(userId) {
      const rows = await db.oAuthAccount.findMany({ where: { userId } });
      return rows.map(toOAuthRecord);
    },
    async delete(userId, provider) {
      await db.oAuthAccount.deleteMany({
        where: { userId, provider: provider as Provider },
      });
    },
  };
}
