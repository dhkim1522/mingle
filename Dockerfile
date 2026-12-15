FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
WORKDIR /app

FROM base AS workspace
RUN npm install --global --ignore-scripts --no-audit pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/
COPY packages ./packages/

FROM workspace AS runtime_deps
RUN pnpm --filter @mingle/server... install --prod --frozen-lockfile --ignore-scripts

FROM workspace AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY apps/server ./apps/server/
COPY apps/web ./apps/web/
COPY docs/architecture/openapi.yaml ./docs/architecture/
RUN pnpm run build:app && rm -f apps/server/dist/local.js apps/server/dist/compile-contract.js

FROM base AS pilot
COPY --from=runtime_deps /app/node_modules ./node_modules
COPY --from=runtime_deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/web/dist-product ./apps/web/dist-product
COPY sites/landing ./sites/landing
COPY infra/probe/supabase-root-2021.crt ./infra/probe/
ENV NODE_ENV=production UV_THREADPOOL_SIZE=7 MINGLE_INSTANCE=pilot NODE_OPTIONS="--max-old-space-size=240" PORT=10000
USER node
EXPOSE 10000
CMD ["node","apps/server/dist/main.js"]
