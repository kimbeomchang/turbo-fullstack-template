FROM node:24.22.3-bookworm-slim AS build
WORKDIR /workspace
ENV LEFTHOOK=0
RUN npm install --global pnpm@12.23.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
ARG VITE_APP_NAME
ARG VITE_SENTRY_DSN
ARG VITE_SENTRY_ENVIRONMENT
ARG VITE_SENTRY_RELEASE
ARG VITE_SENTRY_TRACES_SAMPLE_RATE
ARG VITE_SENTRY_ENABLE_LOGS
RUN pnpm build

FROM node:24.22.3-bookworm-slim AS production-dependencies
WORKDIR /workspace
RUN npm install --global pnpm@12.23.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm --filter api install --prod --frozen-lockfile --ignore-scripts

FROM node:24.22.3-bookworm-slim AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app/apps/api
COPY --from=production-dependencies /workspace/node_modules /app/node_modules
COPY --from=production-dependencies /workspace/apps/api/node_modules ./node_modules
COPY --from=build /workspace/apps/api/package.json ./
COPY --from=build /workspace/apps/api/dist ./dist
COPY --from=build /workspace/apps/api/generated ./generated
COPY --from=build /workspace/apps/web/dist /app/apps/web/dist
COPY scripts/container-healthcheck.mjs ./healthcheck.mjs
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=3 CMD ["node", "healthcheck.mjs"]
CMD ["node", "dist/main.js"]
