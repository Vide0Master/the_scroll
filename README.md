# The Scroll

A social network with a microservice backend where the **content processing happens on the user's device**. The server stays deliberately "dumb" about meaning: it validates, stores, indexes, authenticates and serves.

## How it works

1. Every client runs a small neural network in the browser (a distilled multilingual text-embedding model).
2. When someone posts, the browser turns the text into a semantic vector and sends it with the post. The vector database stores only pointers (`{vector, postID, modelID}`); the posts themselves live in PostgreSQL.
3. Interest tracking is done on the client and never leaves the device.
4. The feed and search work the same way in reverse: the client builds query vectors from its own interest profile, the vector database returns post pointers, and the client fetches the posts.

The server never ranks or recommends anything. The one thing it does with vectors is a check: vector-service recomputes a post's vector from its text to catch forged vectors, and the result is not stored or used for ranking. Accounts that submit forged vectors are penalised (7 days, 30 days, then permanently) and hidden from non-followers in lists.

## Architecture

![Containers of The Scroll](docs/diagrams/c4-container.png)

The browser talks only to the nginx gateway, which routes `/api/<service>` to the services (three replicas each). Services own their databases and call one another over HTTP or Redis streams. More diagrams (context, components, sequences, data models) are Mermaid sources in `docs/diagrams`; `npm run diagrams` renders them.

## Layout

| Path                        | What it is                                                            |
| --------------------------- | --------------------------------------------------------------------- |
| `services/frontend-service` | React + Vite single-page app, includes the in-browser model           |
| `services/user-service`     | Accounts, sessions, roles, follows, notifications, direct messages    |
| `services/post-service`     | Posts, replies, likes, hashtags, search, moderation, vector penalties |
| `services/media-service`    | Uploads and the media lifecycle                                       |
| `services/vector-service`   | Vector index (Qdrant) and the integrity check                         |
| `services/realtime-service` | Server-sent-event streams for live notifications and messages         |
| `services/mail-worker`      | Sends e-mail from a Redis stream                                      |
| `services/jobs-worker`      | Periodic clean-up jobs                                                |
| `packages/backend-core`     | Shared service factory, auth plugin, cache, Redis helpers             |
| `packages/types`            | API contracts shared by the frontend and the services                 |
| `packages/embedding`        | The embedding model's runtime code                                    |
| `docker/`                   | Production images and the nginx gateway (see `docker/README.md`)      |
| `tests/`                    | All tests: `unit/`, `api/`, `e2e/`, on Playwright                     |

Backend: Node.js, Fastify, Prisma, PostgreSQL, Redis (query cache, rate limits, event streams), Qdrant.

## Requirements

Node.js 24, npm, Docker with Compose.

## Development

```bash
npm ci
cp .env.example .env        # then fill in the values
npm run db:generate
npm run db:deploy          # applies the existing migrations (db:migrate is for writing new ones)
npm run dev                 # starts Postgres, Redis, Qdrant and every service
```

The site is served on <http://localhost:3020>. Or use the stack script, which runs the dev stack in the background and stops the production stack first (both want port 3020):

```bash
npm run stack:dev           # start
npm run stack:dev:down      # stop
```

### The model

The in-browser model is not part of the repository, so a fresh clone runs without it: the feed is chronological, posts are saved without a vector, search by meaning is off and vector-service starts with verification off (`VECTOR_VERIFY=off`). To enable it, put the model files in `services/frontend-service/public/models/scroll-student-v4` (git-ignored) and, for the integrity check, mount the same folder into vector-service (see `.env.prod.example`).

The model is a small multilingual student distilled from the teacher BAAI/bge-m3 (MIT licence) on text from OPUS-100, Wikipedia and FineWeb-2; the training code is in `ml/`. Check the licences of those corpora before redistributing the weights.

## API

`docs/openapi.json` describes every route as the gateway exposes it (`npm run openapi` rebuilds it from the services' route tables; no stack needed). Each service keeps its descriptions in `src/openapi.ts`; a unit test fails for a route without one.

## Tests

```bash
npm run test:up             # Postgres, Redis, Qdrant
npm run test:unit           # pure logic, no stack needed
npm run test:api            # HTTP against the services
npm run test:e2e            # browser
npm test                    # everything
npm run test:coverage       # whole suite with V8 coverage of the services (stops both stacks; report in coverage/)
```

`npm run test:<area>` runs one area (for example `test:posts` or `test:auth`); the areas are Playwright projects in `tests/playwright.config.ts`. Playwright starts the services itself, or reuses a running dev stack. `.github/workflows/ci.yml` runs lint, the type check and the unit tests in parallel, then the API suite (2 shards) and the browser suite (3 shards), each shard on its own Postgres, Redis and Qdrant (`suite.yml`); the run page shows a checklist of the stages and the failed specs. `.gitlab-ci.yml` runs lint, the type check, the unit tests and a dependency audit, then a `tests` job with the API and browser suites against throw-away Postgres, Redis and Qdrant services (`ci/test.env`, no model, so verification is off); on the default branch it also builds the images where a Docker runner exists.

## Production

```bash
cp .env.prod.example .env.prod   # fill in the values
npm run stack:prod               # build what changed and start
npm run stack:prod:down          # stop (keeps the data volumes)
```

The compose project runs three replicas of each service behind an nginx gateway, which is the only published port (3020). Put TLS in front of it. Details are in `docker/README.md`. The verifier model for vector-service is mounted from the host; see the comments in `docker-compose.prod.yml` and `.env.prod.example`.

## Conventions

Conventional Commits, Prettier and ESLint as configured in the repository, one logical change per commit.

## License

[MIT](LICENSE)
