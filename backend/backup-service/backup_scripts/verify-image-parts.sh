#!/bin/sh
# Run in the isolated backup container with the restored MinIO volume mounted.
set -eu
archive="$1"
count=0
tar -tzf "$archive" | grep '/part\.1$' | while IFS= read -r item; do
    source_hash=$(tar -xOzf "$archive" "$item" | sha256sum | cut -d ' ' -f1)
    target_hash=$(sha256sum "/minio-data/${item#./}" | cut -d ' ' -f1)
    if [ "$source_hash" != "$target_hash" ]; then
        echo "Image part differs: $item" >&2
        exit 1
    fi
    echo "Verified $item"
done
