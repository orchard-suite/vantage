#!/bin/sh
# One step of a perf twin's bench (dev.yaml's perf profile, DEV-3003,
# VAN-0018): waits for the hub, then makes the crew, fills the twin to its
# next stage, or measures the stage it holds, and prints what it did as JSON
# between two marks for `dev logs bench`. scripts/bench/twin.ts drives the
# steps and saves the twin at each stage. Every word it writes is made up;
# it reads the twin's counts, never its records. ONLY names the surfaces
# to measure, and STATEMENTS keeps each one's busiest statements at level 1.
set -eu
HUB=http://vantage-web:4848
DB="postgres://${VANTAGE_USER}@${VANTAGE_HOST}:${VANTAGE_PORT}/${VANTAGE_DATABASE}?sslmode=require"
bun -e "for (let i = 0; i < 360; i++) { if (await fetch('$HUB/readyz').then((r) => r.ok, () => false)) process.exit(0); await Bun.sleep(5000); } process.exit(1)"
bun scripts/bench/perf.ts step --hub "$HUB" --database-url "$DB" --database-auth azure --stages "${STAGES:-1x,10m,10x}" --levels "${LEVELS:-1,10,200}" --seconds "${SECONDS_EACH:-60}" --redraws "${REDRAWS:-1}" --outside "${OUTSIDE:-http://vantage-outside:4900}" ${ONLY:+--only "$ONLY"} ${STATEMENTS:+--statements} --json /tmp/step.json
echo '--- step.json ---'
cat /tmp/step.json
# The end mark gets a line of its own, whatever the JSON ends with.
echo
echo '--- end step.json ---'
