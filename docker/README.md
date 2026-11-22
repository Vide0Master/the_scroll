# Production images

- `service.Dockerfile`: one recipe for every backend service (`--build-arg SERVICE=user-service|post-service|media-service|vector-service`). Runs from source with `tsx`, because `packages/backend-core` ships as TypeScript.
- `frontend.Dockerfile`: builds the SPA and serves the static files with nginx. It does not route `/api`.
- `../docker-compose.prod.yml` + `../.env.prod.example`: the stack. Migrations run once in `migrate` (`prisma migrate deploy`) before the services start.

The `frontend` image is the gateway (`frontend.nginx.conf`): it serves the SPA and routes `/api/<service>` to the services by name on the compose network (`auth`, `users`, `messages`, `notifications` → user-service, `posts`, `media`, `vectors`), stripping `/api`. `/api/notifications/stream` is unbuffered (server-sent events); `/internal` and unlisted `/api` paths are not routed. Flood limits per client address are `limit_req` zones there (30 r/s, auth 5 r/s); the services keep their own finer limits and read the client address from one trusted proxy hop (`TRUST_PROXY=1`). CORS allows only `APP_PUBLIC_URL` (`CORS_ORIGINS`). Only the gateway is published (127.0.0.1:3020); put TLS in front of it. If you add a service or a route, change this file and `vite.config.ts` together.
