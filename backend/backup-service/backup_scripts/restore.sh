#!/bin/bash
# Restores a chosen backup/<timestamp>/ folder's Postgres dump, Qdrant
# snapshots, and MinIO tarball back into the stack. The stack's postgres/
# qdrant/blob-store services must already be up (docker compose up them
# first) since this runs one-off containers against the same network.
#
# Usage: backend/backup-service/backup_scripts/restore.sh <UTC timestamp, e.g. 20260823T120000Z>
set -euo pipefail
# Git Bash must not rewrite container paths such as /backup into Windows paths.
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../../.."

TIMESTAMP="${1:-}"
if [ -z "$TIMESTAMP" ]; then
    echo "Usage: $0 <backup-timestamp>" >&2
    echo "Available backups:" >&2
    ls -1 ./backup 2>/dev/null >&2 || true
    exit 1
fi

if [[ ! "$TIMESTAMP" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]; then
    echo "ERROR: invalid backup timestamp." >&2
    exit 1
fi

SRC="${RAG_PORTABLE_BACKUP_ROOT:-./backup}/$TIMESTAMP"
if [ ! -d "$SRC" ]; then
    echo "ERROR: backup folder $SRC not found." >&2
    echo "Available backups:" >&2
    ls -1 ./backup 2>/dev/null >&2 || true
    exit 1
fi

echo "Checking backup archives before any data is overwritten..."
for required in postgres.dump minio.tar.gz qdrant/chunks.snapshot qdrant/images.snapshot; do
    if [ ! -s "$SRC/$required" ]; then
        echo "ERROR: missing or empty $SRC/$required; restore refused." >&2
        exit 1
    fi
done
docker compose run --rm --no-deps -T backup pg_restore --list "/backup/$TIMESTAMP/postgres.dump" </dev/null >/dev/null || { echo "ERROR: unreadable database dump" >&2; exit 1; }
docker compose run --rm --no-deps -T backup tar -tzf "/backup/$TIMESTAMP/minio.tar.gz" </dev/null >/dev/null || { echo "ERROR: unreadable image archive" >&2; exit 1; }
for snapshot in "$SRC"/qdrant/*.snapshot; do
    docker compose run --rm --no-deps -T backup tar -tf "/backup/$TIMESTAMP/qdrant/$(basename "$snapshot")" </dev/null >/dev/null || { echo "ERROR: unreadable Qdrant snapshot" >&2; exit 1; }
done

echo "This will OVERWRITE current Postgres, Qdrant, and MinIO data with backup '$TIMESTAMP'."
read -r -p "Type 'yes' to continue: " CONFIRM
CONFIRM="${CONFIRM%$'\r'}"
if [ "$CONFIRM" != "yes" ]; then
    echo "Aborted â€” nothing was changed."
    exit 1
fi

echo "Restoring Postgres from $SRC/postgres.dump ..."
docker compose run --rm --no-deps -T backup bash -c \
    "PGPASSWORD=\$POSTGRES_PASSWORD pg_restore -h \$POSTGRES_HOST -p \$POSTGRES_PORT -U \$POSTGRES_USER -d \$POSTGRES_DB --clean --if-exists /backup/$TIMESTAMP/postgres.dump"
echo "Postgres restored."

echo "Restoring Qdrant collections from $SRC/qdrant/ ..."
shopt -s nullglob
SNAPSHOT_FILES=("$SRC"/qdrant/*.snapshot)
shopt -u nullglob
if [ ${#SNAPSHOT_FILES[@]} -eq 0 ]; then
    echo "  (no qdrant snapshots in this backup)"
else
    for SNAPSHOT_FILE in "${SNAPSHOT_FILES[@]}"; do
        COLLECTION=$(basename "$SNAPSHOT_FILE" .snapshot)
        echo "  restoring collection: $COLLECTION"
        docker compose run --rm --no-deps -T backup bash -c \
            "curl -sf -X DELETE \"http://\$QDRANT_HOST:\$QDRANT_PORT/collections/$COLLECTION\" >/dev/null 2>&1; \
             curl -sf -X POST \"http://\$QDRANT_HOST:\$QDRANT_PORT/collections/$COLLECTION/snapshots/upload?priority=snapshot\" \
                  -H 'Content-Type: multipart/form-data' \
                  -F 'snapshot=@/backup/$TIMESTAMP/qdrant/$COLLECTION.snapshot'" \
            || { echo "ERROR: failed to restore collection $COLLECTION" >&2; exit 1; }
    done
fi
echo "Qdrant restored."

echo "Restoring MinIO data from $SRC/minio.tar.gz ..."
docker compose stop blob-store
docker compose run --rm --no-deps -T backup bash -c \
    "rm -rf /minio-data/* /minio-data/.[!.]* 2>/dev/null; tar -xzf /backup/$TIMESTAMP/minio.tar.gz -C /minio-data"
docker compose start blob-store
echo "MinIO restored."

echo ""
echo "Restore from '$TIMESTAMP' complete. Restart the stack (docker compose restart api ingestion-worker) if needed."
