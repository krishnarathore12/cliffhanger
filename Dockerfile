# CliffHanger — one image, two roles:
#   web:    docker run <img>                (Next.js on :3000)
#   worker: docker run <img> npm run worker:prod
FROM node:22-bookworm-slim AS base

# Remotion's headless Chrome needs these shared libraries.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
    libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 \
    libgbm1 libpango-1.0-0 libcairo2 libasound2 libxrandr2 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS runner
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Pre-fetch Remotion's Chrome Headless Shell so first render is fast.
RUN npx remotion browser ensure || true
# DATABASE_URL is not available at build time; Next pages are dynamic anyway.
RUN npm run build

ENV MEDIA_DIR=/data/media
VOLUME /data/media
EXPOSE 3000
CMD ["npm", "run", "start"]
