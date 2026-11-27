#!/bin/bash
# Deploy ezgym from this checkout: snapshot the DB, rebuild, wait for the API to be healthy.
#   deploy/deploy.sh            production (lift.dufresne.fun, project ezgym, .env)
#   deploy/deploy.sh test       practice copy (lift-test.dufresne.fun, project ezgym-test, .env.test)
# The web container serves ./web read-only, so a web-only change is live as soon as the files change;
# run `node web/tools/stamp.mjs` first so phones pick up the new service worker (it waits until no workout runs).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${1:-}" = "test" ]; then ENVF=.env.test; PROJ=ezgym-test; else ENVF=.env; PROJ=ezgym; fi
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "uncommitted changes: commit first" >&2; exit 1; }
deploy/pre-update.sh "$ENVF"
docker compose -p "$PROJ" --env-file "$ENVF" up -d --build
for i in $(seq 1 30); do
  s=$(docker inspect -f '{{.State.Health.Status}}' "$PROJ-api-1" 2>/dev/null || true)
  [ "$s" = healthy ] && { echo "$PROJ deployed at $(git rev-parse --short HEAD): api healthy"; exit 0; }
  sleep 3
done
echo "$PROJ: api not healthy after 90 s; roll back with the snapshot printed above" >&2; exit 1
