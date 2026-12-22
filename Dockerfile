# Stage 1: Build Angular 21 Frontend
FROM node:22-alpine AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --legacy-peer-deps

COPY frontend/ ./
RUN npm run build

# Stage 2: Build TypeScript Backend
FROM node:22-alpine AS backend-builder

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

# Stage 3: Combined Single-Container Production Runtime (Node.js 22 + Nginx + Supervisor)
FROM node:22-alpine AS runner

RUN apk add --no-cache nginx supervisor gettext

WORKDIR /app/backend
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY --from=backend-builder /app/backend/dist ./dist

# Serve compiled Angular 21 application via Nginx
COPY --from=frontend-builder /app/frontend/dist/nexchat-frontend/browser /usr/share/nginx/html

# Configure Nginx reverse proxy, Supervisor, and container entrypoint
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker/supervisord.conf /etc/supervisord.conf
COPY docker/entrypoint.sh /entrypoint.sh
RUN sed -i 's/\r$//' /entrypoint.sh /etc/supervisord.conf /etc/nginx/templates/default.conf.template \
    && chmod +x /entrypoint.sh

EXPOSE 80

ENTRYPOINT ["/entrypoint.sh"]
