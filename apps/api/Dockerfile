FROM node:22-alpine

RUN corepack enable && corepack prepare pnpm@12.23.0 --activate

WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile

# Definido após o install para que pnpm instale tsx/prisma (devDependencies usadas por start/worker).
ENV NODE_ENV=production

WORKDIR /app/apps/api
EXPOSE 3001
CMD ["pnpm", "start"]
