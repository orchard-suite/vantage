#!/bin/sh
# This run's own hub, seeded from the seed.ts beside this file.
here="$(cd "$(dirname "$0")" && pwd)"
exec sh "$here/../scaffold.sh" "$(basename "$here")"
