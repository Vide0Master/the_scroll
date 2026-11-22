# Static files only: /api is routed to the services by whatever sits in front (see docker/README.md).
FROM node:24-slim AS build
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build -w @the-scroll/frontend-service

FROM nginx:1.27-alpine
COPY docker/frontend.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/services/frontend-service/dist /usr/share/nginx/html
