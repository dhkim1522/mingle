FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS runtime
WORKDIR /probe

FROM runtime AS deps
COPY package.json pnpm-lock.yaml ./
RUN npm install -g --ignore-scripts --no-audit pnpm@12.29.0 && \
    pnpm install --prod --frozen-lockfile --ignore-scripts

FROM runtime AS probe
COPY --from=deps /probe/node_modules ./node_modules
COPY server.mjs service.mjs supabase-root-2021.crt ./
ARG RELEASE=local
ENV RELEASE=$RELEASE NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["node","server.mjs"]

FROM probe AS local
COPY local-tools.mjs ./

# Default Render build intentionally omits the local restore and mail tools.
FROM probe AS staging
