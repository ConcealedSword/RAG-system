#!/bin/bash
# Takes one backup run: Postgres dump + per-collection Qdrant snapshots +
# a MinIO data tarball, into backup/<UTC timestamp>/, then prunes old runs
# beyond BACKUP_RETENTION. Meant to run inside the `backup` compose
# service (has pg_dump matching the server version, curl, jq, tar).
set -uo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/backup}"
RETENTION="${BACKUP_RETENTION:-10}"
MINIO_DATA_DIR="${MINIO_DATA_DIR:-/minio-data}"
TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
PUBLISHED_DEST="$BACKUP_ROOT/$TIMESTAMP"

log() { echo "[backup $TIMESTAMP] $*"; }

# Never let a stale or unregistered computer publish over portable backups.
HANDOFF_STATE="${HANDOFF_STATE:-/handoff/portable-handoff.json}"
if [ -z "${RAG_HOST_ID:-}" ] || [ ! -f "$HANDOFF_STATE" ] ||
   ! jq -e --arg host "$RAG_HOST_ID" '.status == "running" and .owner == $host' "$HANDOFF_STATE" >/dev/null 2>&1; then
    log "ERROR: this PC does not own the active portable handoff; backup refused"
    exit 1
fi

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
    log "ERROR: database has 0 documents - refusing backup to protect older backups"
    exit 1
fi
if ! [[ "$DOC_COUNT" =~ ^[0-9]+$ ]]; then
    log "ERROR: unable to verify the database document count - backup aborted"
    exit 1
fi

DEST=$(mktemp -d "$BACKUP_ROOT/.$TIMESTAMP.XXXXXX") || exit 1
mkdir "$DEST/qdrant" || fail "could not create backup staging directory"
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
    log "WARNING: no qdrant collections found (nothing ingested yet?) â€” continuing"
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
# blob-data volume â€” MinIO single-node file storage is safe to tar while
# running as long as no write is mid-flight, acceptable for this tool's
# personal, low-concurrency use)
if ! tar -czf "$DEST/minio.tar.gz" -C "$MINIO_DATA_DIR" .; then
    fail "minio tarball failed"
fi
log "minio tarball ok ($(du -h "$DEST/minio.tar.gz" | cut -f1))"

# Only publish a successful backup after each archive can be read.
pg_restore --list "$DEST/postgres.dump" >/dev/null || fail "database dump verification failed"
tar -tzf "$DEST/minio.tar.gz" >/dev/null || fail "image archive verification failed"
for SNAPSHOT in "$DEST"/qdrant/*.snapshot; do
    [ -e "$SNAPSHOT" ] || fail "no Qdrant snapshots found"
    tar -tf "$SNAPSHOT" >/dev/null || fail "Qdrant snapshot verification failed"
done

mv -T -- "$DEST" "$PUBLISHED_DEST" || fail "could not publish verified backup"
DEST="$PUBLISHED_DEST"
log "backup run complete: $DEST"
echo "BACKUP_TIMESTAMP=$TIMESTAMP"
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
