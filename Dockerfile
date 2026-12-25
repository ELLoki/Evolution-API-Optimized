# Pinned to a patched Node.js 24 LTS release. Keep tag and digest in sync when bumping.
ARG NODE_IMAGE=node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0

FROM ${NODE_IMAGE} AS builder

ARG DATABASE_PROVIDER=postgresql
ENV DATABASE_PROVIDER=${DATABASE_PROVIDER}

RUN apk add --no-cache git openssl

WORKDIR /evolution

COPY ./package*.json ./
COPY ./tsconfig.json ./
COPY ./tsup.config.ts ./
COPY ./prisma.config.ts ./
COPY ./patches ./patches

RUN npm ci --silent && npx patch-package

COPY ./src ./src
COPY ./public ./public
COPY ./prisma ./prisma
COPY ./manager ./manager
COPY ./runWithProvider.js ./
COPY ./Docker ./Docker

RUN chmod +x ./Docker/scripts/* && sed -i 's/\r$//' ./Docker/scripts/*

# Generate Prisma client at build-time (bundled into dist/ by tsup)
RUN npm run db:generate

# Licensing endpoint is XOR-encoded into the bundle by tsup `define`. Pass the
# pair via build-args (NEVER as runtime env vars) to keep the URL out of the
# compiled JavaScript as a plain literal.
ARG LICENSE_ENDPOINT_ENCODED
ARG LICENSE_ENDPOINT_XOR_KEY
ENV LICENSE_ENDPOINT_ENCODED=${LICENSE_ENDPOINT_ENCODED}
ENV LICENSE_ENDPOINT_XOR_KEY=${LICENSE_ENDPOINT_XOR_KEY}

RUN NODE_OPTIONS="--max-old-space-size=1536" npm run build && \
    npm prune --omit=dev && \
    rm -rf /evolution/node_modules/@ffmpeg-installer

FROM ${NODE_IMAGE} AS final

ARG INSTALL_FFMPEG=true
RUN apk add --no-cache tzdata openssl && \
    if [ "$INSTALL_FFMPEG" = "true" ]; then apk add --no-cache ffmpeg; fi

ENV TZ=UTC
ENV DOCKER_ENV=true
ENV NODE_ENV=production
ENV FFMPEG_PATH=/usr/bin/ffmpeg

WORKDIR /evolution

COPY --from=builder --chown=node:node /evolution/package.json ./package.json
COPY --from=builder --chown=node:node /evolution/node_modules ./node_modules
COPY --from=builder --chown=node:node /evolution/dist ./dist
COPY --from=builder --chown=node:node /evolution/prisma ./prisma
COPY --from=builder --chown=node:node /evolution/prisma.config.ts ./prisma.config.ts
COPY --from=builder --chown=node:node /evolution/manager ./manager
COPY --from=builder --chown=node:node /evolution/public ./public
COPY --from=builder --chown=node:node /evolution/Docker ./Docker
COPY --from=builder --chown=node:node /evolution/runWithProvider.js ./runWithProvider.js

RUN mkdir -p /evolution/instances /evolution/store && chown -R node:node /evolution/instances /evolution/store

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const p=process.env.PORT||process.env.SERVER_PORT||8080;fetch('http://127.0.0.1:'+p+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/bin/sh", "./Docker/scripts/entrypoint.sh"]
