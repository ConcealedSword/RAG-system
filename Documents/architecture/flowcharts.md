# Flowcharts

## 1. Ask a question (`POST /chat/query`)

```mermaid
flowchart TD
    A([Question typed in Chat]) --> B{Model installed?}
    B -- no --> B1[/"400: model not installed"/]
    B -- yes --> C[Load conversation memory:\nsummary + last 15 messages]
    C --> D{Any history?}
    D -- yes --> D1[Rewrite follow-up as a standalone search query]
    D -- no --> E
    D1 --> E[Retrieve: BM25 + vector search, fused by RRF]
    E --> F{Iteration = cap\n3?}
    F -- yes --> K[Stop: answer with best context\nmark possibly incomplete if > 1 pass]
    F -- no --> G[LLM judges: is this context sufficient?]
    G -- sufficient --> L
    G -- insufficient + new query --> H[Reformulate query]
    H --> E
    G -- insufficient, no new query --> K
    K --> L[Generate answer from final passages\n+ conversation context]
    L --> M[Extract per-statement citations\nshort ids c0, c1 → real chunk ids]
    M --> N[(Save query, citations,\nretrieval iterations)]
    N --> O[Append turn to memory;\nolder than 15 messages → summarize]
    O --> P([Answer card: answer, images,\nReasoning, Sources, feedback])
    L -. timeout / error .-> X[/"504/502 with plain message,\nlogged to system_events"/]
```

## 2. Ingest a file

```mermaid
flowchart TD
    A([Register path]) --> B[Scan: compare mtime + content hash]
    B --> C[/New / modified / missing list/]
    C --> D{User approves?}
    D -- decline --> D1[Log 'declined']
    D -- approve --> E{Size ≤ 250 MB?}
    E -- no --> E1[Mark failed + log size cap]
    E -- yes --> F[Extract with 60 s timeout]
    F -- timeout --> F1[Mark failed + log timeout]
    F -- error --> F2[Mark failed + log error]
    F -- ok --> G[Pictures: CLIP vector + VLM caption + upload to blob store]
    G --> H[Chunk text, tables, captions]
    H --> I[Embed with BGE-M3]
    I --> J[(Atomic replace: Postgres rows + Qdrant vectors)]
    J --> K([Document 'active'])
```

## 3. Switch the picture-reading AI

```mermaid
flowchart TD
    A([Pick a different model]) --> B{Installed and image-capable?}
    B -- no --> B1[/"400"/]
    B -- yes --> C[Save to app_settings + log model_switch]
    C --> D{Documents with pictures captioned\nby another model?}
    D -- none --> Z([Done])
    D -- some --> E[/Prompt: Re-read now?/]
    E -- Not now --> Z
    E -- Re-read now --> F[Background job: re-ingest each stale document\nusing the new model]
    F --> G[Progress shown; each file logged]
    G --> Z
```

## 4. Feedback and logging

```mermaid
flowchart LR
    A([👍/👎 + comment]) --> B[(feedback\none row per answer, upsert)]
    S1[Ingestion events] --> L
    S2[System events\nstartup, model switch, paths, backups, errors] --> L
    S3[Questions] --> L
    S4[Retrieval passes + rankings] --> L
    B --> L[Unified feed: GET /logs]
    L --> V([Logs page / CSV export /\nfull question trace])
```
