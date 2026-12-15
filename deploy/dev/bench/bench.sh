#!/bin/sh
# The load test of a perf twin (dev.yaml's perf profile, DEV-3003): waits for
# the hub, pads the twin to TIMES its own size with the scenario script, runs
# every surface at each level of people, and prints the run as JSON between
# two marks for `dev logs bench`. Every word it writes is made up; it reads
# the twin's counts, never its records.
set -eu
HUB=http://vantage-web:4848
DB="postgres://${VANTAGE_USER}@${VANTAGE_HOST}:${VANTAGE_PORT}/${VANTAGE_DATABASE}?sslmode=require"
bun -e "for (let i = 0; i < 360; i++) { if (await fetch('$HUB/readyz').then((r) => r.ok, () => false)) process.exit(0); await Bun.sleep(5000); } process.exit(1)"
bun scripts/bench/perf.ts pad --hub "$HUB" --database-url "$DB" --database-auth azure --times "${TIMES:-10}"
bun scripts/bench/perf.ts run --hub "$HUB" --levels "${LEVELS:-1,10,200}" --seconds "${SECONDS_EACH:-60}" --redraws "${REDRAWS:-1}" --json /tmp/run.json --score
echo '--- run.json ---'
cat /tmp/run.json
echo '--- end run.json ---'
