FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY scripts/prepare-sdk.cjs scripts/prepare-sdk.cjs
COPY public/ public/
RUN node scripts/prepare-sdk.cjs

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 APP_ORIGIN=http://localhost:8080
COPY --from=build --chown=node:node /app/public/ ./public/
COPY --chown=node:node scripts/server.cjs scripts/ezviz-api.cjs scripts/session-cache.cjs ./scripts/
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8080/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "scripts/server.cjs"]
