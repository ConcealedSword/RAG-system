#!/bin/bash
# Takes one backup run: Postgres dump + per-collection Qdrant snapshots +
# a MinIO data tarball, into backup/<UTC timestamp>/, then prunes old runs
# beyond BACKUP_RETENTION. Meant to run inside the `backup` compose
# service (has pg_dump matching the server version, curl, jq, tar).
set -uo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/backup}"
RETENTION="${BACKUP_RETENTION:-20}"
MINIO_DATA_DIR="${MINIO_DATA_DIR:-/minio-data}"
TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
DEST="$BACKUP_ROOT/$TIMESTAMP"

log() { echo "[backup $TIMESTAMP] $*"; }

fail() {
    log "ERROR: $*"
    log "removing partial backup at $DEST"
    rm -rf "$DEST"
    exit 1
}

mkdir -p "$DEST/qdrant" || fail "could not create $DEST"
log "starting backup run"

# 1. Postgres dump (custom format, so pg_restore can do selective/parallel restore)
if ! PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" \
    -U "$POSTGRES_USER" -F c -d "$POSTGRES_DB" -f "$DEST/postgres.dump"; then
    fail "pg_dump failed"
fi
log "postgres dump ok ($(du -h "$DEST/postgres.dump" | cut -f1))"

# 2. Qdrant snapshots, one per collection
QDRANT_URL="http://$QDRANT_HOST:$QDRANT_PORT"
COLLECTIONS=$(curl -sf "$QDRANT_URL/collections" | jq -r '.result.collections[].name') \
    || fail "could not list qdrant collections"

if [ -z "$COLLECTIONS" ]; then
    log "WARNING: no qdrant collections found (nothing ingested yet?) — continuing"
fi

for COLLECTION in $COLLECTIONS; do
    SNAPSHOT_NAME=$(curl -sf -X POST "$QDRANT_URL/collections/$COLLECTION/snapshots" | jq -r '.result.name')
    if [ -z "$SNAPSHOT_NAME" ] || [ "$SNAPSHOT_NAME" = "null" ]; then
        fail "failed to create qdrant snapshot for collection '$COLLECTION'"
    fi
    curl -sf -o "$DEST/qdrant/$COLLECTION.snapshot" \
        "$QDRANT_URL/collections/$COLLECTION/snapshots/$SNAPSHOT_NAME" \
        || fail "failed to download qdrant snapshot for '$COLLECTION'"
    log "qdrant snapshot for '$COLLECTION' ok"
done

# 3. MinIO data tarball (raw data directory, mounted read-write from the
# blob-data volume — MinIO single-node file storage is safe to tar while
# running as long as no write is mid-flight, acceptable for this tool's
# personal, low-concurrency use)
if ! tar -czf "$DEST/minio.tar.gz" -C "$MINIO_DATA_DIR" .; then
    fail "minio tarball failed"
fi
log "minio tarball ok ($(du -h "$DEST/minio.tar.gz" | cut -f1))"

log "backup run complete: $DEST"

# 4. Prune backups beyond retention (oldest first, by timestamp-sorted dir name)
cd "$BACKUP_ROOT" || fail "could not cd into $BACKUP_ROOT"
EXCESS=$(ls -1d */ 2>/dev/null | sed 's#/$##' | sort | head -n -"$RETENTION" 2>/dev/null)
if [ -n "$EXCESS" ]; then
    echo "$EXCESS" | while read -r OLD; do
        [ -n "$OLD" ] || continue
        log "pruning old backup: $OLD"
        rm -rf "$OLD"
    done
fi

exit 0
