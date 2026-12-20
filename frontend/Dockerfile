# Stage 1: Build static SPA bundle
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

ARG VITE_API_BASE_URL=/api/v1
ARG VITE_ENABLE_DEMO=false
ARG VITE_AUTH_MODE=cookie

ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_ENABLE_DEMO=${VITE_ENABLE_DEMO}
ENV VITE_AUTH_MODE=${VITE_AUTH_MODE}

COPY . .
RUN npm run build

# Stage 2: Serve static assets and reverse-proxy /api/ via unprivileged Nginx
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY --chown=101:101 nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=101:101 --from=builder /app/dist /usr/share/nginx/html

USER 101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
