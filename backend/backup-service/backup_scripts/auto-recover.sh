#!/bin/bash
# Run from launch.bat (Git Bash). If the database has 0 documents but a backup
# containing data exists, prints RESTORE_CANDIDATE=<timestamp> (copying it from
# backup-keep/ into backup/ if needed). Changes nothing else.
cd "$(dirname "$0")/../../.."
COUNT=$(docker exec rag-postgres psql -U "${POSTGRES_USER:-rag}" -d "${POSTGRES_DB:-rag}" -Atc "SELECT count(*) FROM documents" 2>/dev/null)
[ "$COUNT" = "0" ] || exit 0
for d in $(ls -1d backup/2*/ backup-keep/2*/ 2>/dev/null | sed 's#/$##' | awk -F/ '{print $NF" "$0}' | sort -r | awk '{print $2}'); do
    n=$(cat "$d/docs_count.txt" 2>/dev/null)
    if [ -z "$n" ]; then
        # older backups have no marker: a dump over 100 KB means it held data
        [ "$(wc -c < "$d/postgres.dump" 2>/dev/null || echo 0)" -gt 100000 ] && n=1 || n=0
    fi
    if [ "$n" != "0" ] && [ -f "$d/postgres.dump" ]; then
        ts=$(basename "$d")
        [ -d "backup/$ts" ] || cp -r "$d" "backup/$ts"
        echo "RESTORE_CANDIDATE=$ts"
        exit 0
    fi
done
