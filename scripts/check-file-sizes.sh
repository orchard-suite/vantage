#!/usr/bin/env bash
# Fails when a TypeScript source file exceeds the hard cap (600 lines) unless
# its first line carries a @file-size-exception marker.
set -euo pipefail
cd "$(dirname "$0")/.."
cap=600
fail=0
while read -r lines f; do
  [ "$f" = total ] && continue
  if [ "$lines" -gt "$cap" ]; then
    if head -1 "$f" | grep -q "@file-size-exception"; then continue; fi
    echo "too long ($lines > $cap): $f"
    fail=1
  fi
done < <(find packages \( -name node_modules -o -name dist \) -prune -o -name '*.ts' -not -name '*.d.ts' -print0 | xargs -0 wc -l)
exit $fail
