#!/bin/bash
# Standard way to stop the stack — takes a fresh backup first, since
# `docker compose down` has no built-in pre-hook. Use this instead of
# calling `docker compose down` directly.
set -euo pipefail
cd "$(dirname "$0")/../../.."

echo "Taking a backup before shutting down..."
docker compose run --rm backup /scripts/backup.sh

echo "Backup complete. Stopping the stack..."
docker compose down
