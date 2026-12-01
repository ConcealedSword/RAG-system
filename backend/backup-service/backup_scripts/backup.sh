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

# Best-effort: also record backup events in the app's system_events table so
# they show up on the Logs page. Never allowed to break or fail the backup.
log_db() {
    local event_type="$1" action="$2" message="${3:-}"
    PGPASSWORD="$POSTGRES_PASSWORD" psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER"         -d "$POSTGRES_DB" -q -v ON_ERROR_STOP=1         -v et="$event_type" -v act="$action" -v msg="$message" -v ts="$TIMESTAMP" -v dest="$DEST" <<'SQL' >/dev/null 2>&1 || true
INSERT INTO system_events (event_type, component, detail)
VALUES (:'et'::system_event_type, 'backup',
        jsonb_build_object('action', :'act', 'timestamp', :'ts', 'path', :'dest', 'message', :'msg'));
SQL
}

fail() {
    log "ERROR: $*"
    log_db error backup_failed "$*"
    log "removing partial backup at $DEST"
    rm -rf "$DEST"
    exit 1
}

# Safety: never back up an EMPTY database. If the volumes were ever lost, an
# empty backup every 2 hours would eventually push out the good ones.
DOC_COUNT=$(PGPASSWORD="$POSTGRES_PASSWORD" psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER"     -d "$POSTGRES_DB" -Atc "SELECT count(*) FROM documents" 2>/dev/null || echo "")
if [ "$DOC_COUNT" = "0" ]; then
    log "database has 0 documents - skipping backup so older backups with data are kept"
    exit 0
fi

mkdir -p "$DEST/qdrant" || fail "could not create $DEST"
log "starting backup run"
log_db other backup_started

# 1. Postgres dump (custom format, so pg_restore can do selective/parallel restore)
if ! PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" \
    -U "$POSTGRES_USER" -F c -d "$POSTGRES_DB" -f "$DEST/postgres.dump"; then
    fail "pg_dump failed"
fi
echo "${DOC_COUNT:-unknown}" > "$DEST/docs_count.txt"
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
log_db other backup_completed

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
