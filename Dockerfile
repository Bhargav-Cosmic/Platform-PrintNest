# Multi-stage production Dockerfile for PrintNest Platform
FROM node:20-alpine AS builder

WORKDIR /app

# 1. Build Client Static Assets
COPY client/package*.json ./client/
RUN cd client && npm ci

COPY client/ ./client/
RUN cd client && npm run build

# 2. Production Runner
FROM node:20-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000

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
