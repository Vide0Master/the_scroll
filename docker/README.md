# Production images

- `service.Dockerfile`: one recipe for every backend service (`--build-arg SERVICE=user-service|post-service|media-service|vector-service`). Runs from source with `tsx`, because `packages/backend-core` ships as TypeScript.
- `frontend.Dockerfile`: builds the SPA and serves the static files with nginx. It does not route `/api`.
- `../docker-compose.prod.yml` + `../.env.prod.example`: the stack. Migrations run once in `migrate` (`prisma migrate deploy`) before the services start.

`/api/<service>` is routed by whatever sits in front of the containers (the Vite dev proxy has no production counterpart yet): `/api/auth`, `/api/users`, `/api/notifications`, `/api/messages` → 3021, `/api/posts` → 3022, `/api/media` → 3023, `/api/vectors` → 3024, each with the `/api` prefix stripped; the rest → 3020. Keep `/api/notifications/stream` unbuffered (server-sent events).
