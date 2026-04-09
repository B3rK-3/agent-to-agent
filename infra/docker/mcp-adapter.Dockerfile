FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY mcp-server-adapter/package*.json ./mcp-server-adapter/

RUN npm ci --workspaces --include-root

COPY mcp-server-adapter ./mcp-server-adapter
RUN cd mcp-server-adapter && npm run build

FROM node:20-alpine

WORKDIR /app

RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001

COPY --from=builder --chown=nodejs:nodejs /app/mcp-server-adapter/dist ./dist

RUN chown -R nodejs:nodejs /app

USER nodejs

ENV NODE_ENV=production

CMD ["node", "dist/index.js"]