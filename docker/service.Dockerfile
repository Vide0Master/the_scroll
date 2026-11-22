# One image recipe for every backend service: docker build --build-arg SERVICE=user-service .
# Services run from source with tsx, as in dev: packages/backend-core is shipped as TypeScript
# (its package.json main is src/index.ts), so there is no compiled `node dist` to start.
FROM node:24-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
RUN npm ci

ARG SERVICE
ENV SERVICE=${SERVICE}
# Prisma clients: committed for post-service, generated for the others (no-op without a schema).
RUN npm run db:generate --if-present -w services/${SERVICE}

ENV NODE_ENV=production
WORKDIR /app/services/${SERVICE}
CMD ["npx", "tsx", "src/index.ts"]
