# Keep Playwright tag strictly aligned with apps/worker/package.json
FROM mcr.microsoft.com/playwright:v1.66.1-noble AS base

WORKDIR /app

# Copy root lockfile and all workspace manifests for deterministic npm ci
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY apps/demo-target/package.json apps/demo-target/

RUN npm ci --workspace=packages/shared --workspace=apps/demo-target --workspace=apps/worker --include-workspace-root=false

COPY packages/shared/ packages/shared/
COPY apps/demo-target/ apps/demo-target/
COPY apps/worker/ apps/worker/

RUN npm run build --workspace=packages/shared && npm run build --workspace=apps/demo-target && npm run build --workspace=apps/worker

USER pwuser

ENV NODE_ENV=production
ENV MAX_CONCURRENT_RUNS=1

CMD ["node", "apps/worker/dist/index.js"]
