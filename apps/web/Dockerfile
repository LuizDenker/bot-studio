FROM node:22-alpine

RUN corepack enable && corepack prepare pnpm@12.23.0 --activate

WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile

# Os rewrites do Next são resolvidos no build, então o originating da API precisa
# ser informado como build arg quando a web roda em container.
ARG API_ORIGIN=http://api:3001
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    API_ORIGIN=$API_ORIGIN

RUN pnpm --filter @bothub/web build

WORKDIR /app/apps/web
EXPOSE 3000
CMD ["pnpm", "start"]
