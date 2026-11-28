# The gateway: routes /api/<service> to the services and everything else to `web`
# (docker/gateway.nginx.conf). No site files inside, so it changes only with the route table.
FROM nginx:1.27-alpine
COPY docker/gateway.nginx.conf /etc/nginx/conf.d/default.conf
