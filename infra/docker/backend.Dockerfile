FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY backend/package*.json ./backend/

RUN npm ci --workspaces --include-root

COPY backend ./backend
RUN cd backend && npm run build

FROM node:20-alpine

WORKDIR /app

RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001

COPY --from=builder --chown=nodejs:nodejs /app/backend/dist ./dist
COPY --from=builder --chown=nodejs:nodejs /app/backend/package*.json ./

RUN npm ci --omit=dev --production

RUN mkdir -p /app/data && chown -R nodejs:nodejs /app

USER nodejs

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_URL=sqlite://data/acp.db

EXPOSE 3000

CMD ["node", "dist/index.js"]