#!/usr/bin/env bash
# Waits until every film, picture, and practice the guide's pages show has been made
# (.github/workflows/films.yml), so no release ships a page with an empty
# place on it. A release whose pages show nothing new waits for nothing. One
# that was tried and stopped is in looks.json with why, so it is not waited
# for, and when no run is left that could make one, the release goes on.
#   IMAGE=<registry/name> scripts/await-pictures.sh
set -euo pipefail
cd "$(dirname "$0")/.."

shown=$(grep -rhoE '\((films|pictures(/practices)?)/[a-z0-9-]+\.(mp4|webp|json)\)' guide/pages | tr -d '()' | sort -u)

tried() {
  docker pull -q --platform linux/amd64 "$IMAGE:films-latest" > /dev/null || return 0
  local id
  id=$(docker create --platform linux/amd64 "$IMAGE:films-latest" none)
  docker cp "$id:/films/looks.json" - | tar -xO | jq -r 'keys[]' | sort -u
  docker rm "$id" > /dev/null
}

running() {
  gh run list --workflow films.yml --branch main --limit 10 --json status --jq '[.[] | select(.status != "completed")] | length'
}

for _ in $(seq 1 60); do
  # The run is asked first: one that ends between the two questions has put its pictures there.
  left=$(running)
  due=$(comm -23 <(echo "$shown") <(tried))
  if [ -z "$due" ]; then echo "every picture the guide shows is made"; exit 0; fi
  if [ "$left" = 0 ]; then echo "no run is left to make these, so the release goes on without them:"; echo "$due"; exit 0; fi
  echo "waiting for $(echo "$due" | wc -l | tr -d ' ') pictures"
  sleep 20
done
echo "the pictures took more than 20 minutes, so the release goes on without them"
