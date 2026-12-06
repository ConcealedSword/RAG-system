# Database relationships

This diagram reflects the foreign keys in the live PostgreSQL schema inspected on 2026-12-04. Qdrant vectors and MinIO image data are separate stores and are not PostgreSQL foreign keys. `eval_runs` stores run details in JSON and has no foreign keys to individual questions.

```mermaid
erDiagram
    documents ||--o{ chunks : contains
    documents ||--o{ images : contains
    queries ||--o{ citations : has
    chunks o|--o{ citations : supports
    images o|--o{ citations : illustrates
    queries ||--o{ retrieval_iterations : records
    queries ||--o{ evaluations : has
    queries ||--o{ feedback : receives
    queries o|--o{ eval_questions : originates
    eval_questions ||--o{ eval_expected : expects
    documents ||--o{ eval_expected : identifies
    chunks o|--o{ eval_expected : specifies
```

Other tables, including `eval_runs`, `ingestion_events`, `system_events`, `conversation_state`, and `app_settings`, have no database foreign keys represented here. Some may have logical relationships represented by stored IDs or JSON.
