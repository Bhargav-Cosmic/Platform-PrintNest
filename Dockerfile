# Multi-stage production Dockerfile for PrintNest Platform with Headless LibreOffice
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# 1. Build Client Static Assets
COPY client/package*.json ./client/
RUN cd client && npm ci

COPY client/ ./client/
RUN cd client && npm run build

# 2. Production Runner with Headless LibreOffice for Universal Office Conversion
FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
ENV LIBREOFFICE_PATH=/usr/bin/soffice

# Install LibreOffice & Microsoft-compatible metric fonts for 1:1 Word, Excel, and PPT rendering
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice \
    libreoffice-writer \
    libreoffice-calc \
    libreoffice-impress \
    fonts-liberation \
    fonts-dejavu-core \
    fonts-crosextra-carlito \
    fonts-crosextra-caladea \
    fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

# Install server dependencies
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev

# Copy server code
COPY server/ ./server/

# Copy built frontend into client/dist for server static hosting
COPY --from=builder /app/client/dist ./client/dist

# Create uploads and data directories
RUN mkdir -p server/uploads server/data

EXPOSE 5000

CMD ["node", "server/server.js"]
