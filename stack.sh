#!/bin/bash
# One entry point for both stacks. They never run together: both want :3020.
#   ./stack.sh dev-up | dev-down | prod-up | prod-down
cd "$(dirname "$0")" || exit 1

PROD=(docker compose --env-file .env.prod -f docker-compose.prod.yml)
DEV_PID=.turbo/dev-stack.pid
DEV_LOG=.turbo/dev-stack.log

dev_down() {
	if [ -f "$DEV_PID" ]; then
		# The pid is the session leader of the dev stack, so this takes turbo and its children.
		kill -TERM -- "-$(cat "$DEV_PID")" 2>/dev/null
		rm -f "$DEV_PID"
	fi
	docker compose -f dev-docker-compose.yml down
}

prod_down() {
	# Never -v: it deletes the data volumes.
	"${PROD[@]}" down
}

case "$1" in
dev-up)
	prod_down
	dev_down
	mkdir -p .turbo
	docker compose -f dev-docker-compose.yml up -d --wait || exit 1
	setsid npx dotenv -e .env -- ./node_modules/.bin/turbo run dev >"$DEV_LOG" 2>&1 &
	echo $! >"$DEV_PID"
	echo "dev stack starting, log: $DEV_LOG"
	;;
dev-down) dev_down ;;
prod-up)
	dev_down
	# Layers are cached, so only images whose sources changed are rebuilt.
	"${PROD[@]}" up -d --build
	;;
prod-down) prod_down ;;
*)
	echo "usage: $0 dev-up|dev-down|prod-up|prod-down" >&2
	exit 1
	;;
esac
