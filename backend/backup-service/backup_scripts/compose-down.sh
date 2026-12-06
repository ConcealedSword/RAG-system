#!/bin/bash
# Standard way to stop the stack — takes a fresh backup first, since
# `docker compose down` has no built-in pre-hook. Use this instead of
# calling `docker compose down` directly.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../../.."

STATE_ROOT="${RAG_PORTABLE_STATE_ROOT:-.}"
if [ -n "${RAG_PORTABLE_LOCAL_ROOT:-}" ]; then
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File './backend/backup-service/backup_scripts/portable-state.ps1' -Mode CheckOwner -StateRoot "$(cygpath -w "$STATE_ROOT")" -LocalRoot "$(cygpath -w "$RAG_PORTABLE_LOCAL_ROOT")"
else
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File './backend/backup-service/backup_scripts/portable-state.ps1' -Mode CheckOwner -StateRoot "$(cygpath -w "$STATE_ROOT")"
fi

echo "Stopping application writers, the image store and the scheduled backup before the handoff..."
docker compose stop frontend api ingestion-worker backup blob-store

echo "Taking and verifying a fresh backup before shutting down..."
if ! OUTPUT=$(docker compose run --rm --no-deps backup /scripts/backup.sh); then
    echo "$OUTPUT"
    echo "ERROR: backup failed. Handoff is not complete; use this same PC to recover." >&2
    exit 1
fi
echo "$OUTPUT"
TIMESTAMP=$(printf '%s\n' "$OUTPUT" | sed -n 's/^BACKUP_TIMESTAMP=//p' | tail -n 1)
if [[ ! "$TIMESTAMP" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]; then
    echo "ERROR: backup did not return a valid timestamp; handoff refused." >&2
    exit 1
fi

echo "Backup verified. Stopping the remaining services..."
docker compose down
echo "Publishing the handoff marker on the portable drive..."
if [ -n "${RAG_PORTABLE_LOCAL_ROOT:-}" ]; then
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File './backend/backup-service/backup_scripts/portable-state.ps1' -Mode Finish -Timestamp "$TIMESTAMP" -StateRoot "$(cygpath -w "$STATE_ROOT")" -LocalRoot "$(cygpath -w "$RAG_PORTABLE_LOCAL_ROOT")"
else
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File './backend/backup-service/backup_scripts/portable-state.ps1' -Mode Finish -Timestamp "$TIMESTAMP" -StateRoot "$(cygpath -w "$STATE_ROOT")"
fi
echo "Safe handoff complete. The drive can now be moved."
