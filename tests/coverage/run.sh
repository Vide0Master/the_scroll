#!/bin/bash
# Code coverage of the services and packages by the whole Playwright suite (unit, api, e2e).
# The services run here directly under node with V8 coverage on (the usual dev stack cannot be
# measured: `tsx watch` is killed without letting node write its coverage). Report: coverage/.
#   npm run test:coverage            everything
#   npm run test:coverage -- --project=posts   what Playwright is given after `--`
cd "$(dirname "$0")/../.." || exit 1

ROOT=$PWD
export NODE_V8_COVERAGE="$ROOT/coverage/tmp"
export VECTOR_VERIFY=shadow AUTH_IP_ATTEMPTS=100000 PENALTY_CACHE_MS=0

# Both stacks want :3020.
./stack.sh prod-down >/dev/null 2>&1
./stack.sh dev-down >/dev/null 2>&1
rm -rf coverage
mkdir -p coverage/tmp .turbo
docker compose -f dev-docker-compose.yml up -d --wait || exit 1

start() { # name, directory, command...
	local name=$1 dir=$2
	shift 2
	# The shell becomes the session leader and then the service itself, so its pid is the group
	# to signal at the end.
	(cd "$dir" && setsid bash -c 'echo $$ >"$0"; exec "$@"' "$ROOT/.turbo/coverage-$name.pid" "$@" \
		>"$ROOT/.turbo/coverage-$name.log" 2>&1 &)
}

DOTENV="$ROOT/node_modules/.bin/dotenv -e $ROOT/.env --"
NODE="node --enable-source-maps --import tsx --import $ROOT/tests/coverage/exit-on-term.mjs"

for service in user-service post-service media-service vector-service realtime-service mail-worker jobs-worker; do
	start "$service" "services/$service" $DOTENV $NODE src/index.ts
done
# The site itself is not measured; it only has to be there for the browser tests.
start frontend services/frontend-service env -u NODE_V8_COVERAGE $DOTENV "$ROOT/node_modules/.bin/vite" --host

./node_modules/.bin/dotenv -e .env -- ./node_modules/.bin/playwright test -c tests "$@"
STATUS=$?

for pidfile in .turbo/coverage-*.pid; do
	kill -TERM -- "-$(cat "$pidfile")" 2>/dev/null
	rm -f "$pidfile"
done
sleep 5

./node_modules/.bin/c8 report \
	--temp-directory coverage/tmp --reports-dir coverage \
	--all --src services --src packages \
	--include 'services/*/src/**' --include 'packages/*/src/**' \
	--exclude '**/generated/**' --exclude 'services/frontend-service/**' --exclude 'tests/**' \
	--reporter text-summary --reporter html --reporter lcov

exit $STATUS
