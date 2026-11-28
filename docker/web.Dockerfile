# The static site (docker/web.nginx.conf); the gateway in front of it is docker/gateway.Dockerfile.
FROM node:24-slim AS build
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build -w @the-scroll/frontend-service

FROM nginx:1.27-alpine
COPY docker/web.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/services/frontend-service/dist /usr/share/nginx/html
