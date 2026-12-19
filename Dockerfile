FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS tools
RUN npm install -g pnpm@10.34.10 --ignore-scripts --no-audit --no-fund

# The root production dependencies are all the HTTP server needs from npm.
FROM tools AS server-deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

FROM tools AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch --ignore-scripts
COPY . .
RUN pnpm install --offline --frozen-lockfile --ignore-scripts && pnpm build
# The HTTP service needs the compiled engine, rules data and browser export.
# Keep Next, build tools and development dependencies out of the runtime.
RUN set -eu; mkdir -p /runtime/node_modules/@dnd; \
    for pkg in calculation-trace content-schema rules-api rules-core; do \
      dest=/runtime/node_modules/@dnd/$pkg; mkdir "$dest"; \
      cp -R packages/$pkg/package.json packages/$pkg/dist "$dest/"; \
    done

FROM base AS runtime
ENV NODE_ENV=production CAMPAIGN_DATA_DIR=/data CAMPAIGN_HOST=0.0.0.0 CAMPAIGN_PORT=9991
RUN mkdir /data /backups && chown 10001:10001 /data /backups && chmod 700 /data /backups
COPY --from=server-deps /app/node_modules ./node_modules
COPY --from=build /runtime/ ./
COPY --from=build /app/apps/web/out ./apps/web/out
COPY apps/web/scripts/ ./apps/web/scripts/
# The installed packages, shared by the browser and the server.
COPY apps/web/src/lib/system-packages.mjs apps/web/src/lib/installed-packages.mjs ./apps/web/src/lib/
COPY packages/system-workflows/ ./packages/system-workflows/
COPY packages/content-srd-5.2.1/ ./packages/content-srd-5.2.1/
COPY packages/content-dc20-0.10/ ./packages/content-dc20-0.10/
COPY packages/content-gumshoe-srd/ ./packages/content-gumshoe-srd/
USER 10001:10001
EXPOSE 9991
HEALTHCHECK --interval=30s --timeout=5s --start-period=12s --retries=3 \
  CMD ["node","-e","fetch('http://127.0.0.1:9991/api/session').then(async r=>{if(!r.ok||!(await r.json()).available)process.exit(1)})"]
CMD ["node","apps/web/scripts/campaign-cli.mjs"]
