FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY dashboard/package*.json ./dashboard/

RUN npm ci --workspaces --include-root

COPY dashboard ./dashboard
RUN cd dashboard && npm run build

FROM nginx:alpine

COPY --from=builder --chown=nginx:nginx /app/dashboard/dist /usr/share/nginx/html
COPY infra/docker/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]