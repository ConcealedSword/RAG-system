# System Architecture

## Service diagram

```mermaid
flowchart LR
    subgraph Host["Host machine (Windows)"]
        Ollama["Ollama (portable)\nlocalhost:11500"]
    end

    subgraph Compose["Docker Compose — rag-system"]
        FE["frontend\n:3110"]
        API["api (FastAPI)\n:8100"]
        WORKER["ingestion-worker"]
        QD["qdrant\n:6333/6334"]
        PG["postgres\n:5442"]
        BLOB["blob-store (MinIO)\n:9100/9101"]
    end

    Drive[("M:\\Personal Projects\ (bind mount, read-only)")]

    FE -->|REST| API
    API --> QD
    API --> PG
    API -->|extracted images only| BLOB
    API -->|host.docker.internal:11500| Ollama
    WORKER --> QD
    WORKER --> PG
    WORKER -->|writes extracted images| BLOB
    WORKER -->|host.docker.internal:11500| Ollama
    Drive -.->|read-only mount: raw files, read directly| API
    Drive -.->|read-only mount: raw files, read directly| WORKER
```

## Notes
- `api` and `ingestion-worker` are separate processes so large ingestion
  jobs never block chat requests (Technical Spec §3).
- Ollama is external and unmodified by this project; both `api` and
  `ingestion-worker` reach it via `host.docker.internal:11500`.
- The Drive bind-mount source is `M:\Personal Projects` (see
  `docker-compose.yml` / `.env` → `DRIVE_MOUNT_SOURCE`); all registered
  ingestion paths must resolve under this mount.
- **Blob store (MinIO) holds extracted images only** — never raw source
  documents. Raw files are read and previewed directly from the bind
  mount (`documents.source_path`); MinIO is written to only when
  Milestone 3's extractors pull an embedded image out of a PDF/PPTX. See
  "What is MinIO, and why" in the Technical Spec §3 (v1.5) for the full
  rationale.
- Ports are tracked centrally in `M:\Personal Projects\PORTS.md`.
- **Backup service:** a seventh container (`backup`) dumps Postgres, snapshots
  Qdrant and tars MinIO every 2 hours, and logs each run to
  `system_events`. Not shown in the diagram above for clarity.
- **Where chat state lives:** `conversation_state` (window + summary),
  `queries`, `citations`, `retrieval_iterations`, `feedback` in Postgres;
  `app_settings` holds runtime choices (picture-reading model).
- See also: [use-case-diagram.md](use-case-diagram.md) and
  [flowcharts.md](flowcharts.md).

