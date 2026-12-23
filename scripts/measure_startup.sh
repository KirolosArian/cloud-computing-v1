#!/usr/bin/env bash
# ============================================================================
# Startup Time Measurement Script for LearnLens
# Measures exact elapsed time (in seconds) from service start until
# /api/health returns HTTP 200 with "healthy".
# Usage: ./scripts/measure_startup.sh [HEALTH_URL]
# Example: ./scripts/measure_startup.sh http://localhost:3000/api/health
# ============================================================================

set -euo pipefail

URL="${1:-http://localhost:3000/api/health}"
START_NS=$(date +%s%N)

echo "Polling $URL ..."
while true; do
    BODY=$(curl -s --max-time 2 "$URL" || true)
    if echo "$BODY" | grep -q '"status":"healthy"'; then
        END_NS=$(date +%s%N)
        ELAPSED_MS=$(( (END_NS - START_NS) / 1000000 ))
        ELAPSED_SEC=$(awk "BEGIN { printf \"%.3f\", $ELAPSED_MS / 1000 }")
        echo "Healthy response received in ${ELAPSED_SEC}s ($ELAPSED_MS ms)"
        echo "Response: $BODY"
        break
    fi
    sleep 0.2
done
