# Use-Case Diagram

The system has a single human actor (the owner — no multi-user support or
authentication in v1) and two external systems it depends on.

```mermaid
flowchart LR
    User(["Owner"])
    Ollama(["Ollama\n(local AI models)"])
    Drive(["Documents drive\nM:\\Personal Projects"])

    subgraph System["RAG System"]
        direction TB
        UC1["Register a folder / file"]
        UC2["Scan for changes and approve files"]
        UC3["Manage documents\n(open, view chunks, disable, remove)"]
        UC4["Choose picture-reading AI\nand re-read documents"]
        UC5["Ask a question"]
        UC6["Review reasoning and sources"]
        UC7["Open a cited document\n(with highlight)"]
        UC8["Give feedback 👍/👎"]
        UC9["Continue / reopen / delete a chat"]
        UC10["Choose the answering AI"]
        UC11["Review the activity log\n(and export CSV)"]
        UC12["Check system health"]
        UC13["Learn the concepts"]
        UC14["Switch light / dark theme"]
        UC15["Automatic backups"]
    end

    User --- UC1 & UC2 & UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC9 & UC10 & UC11 & UC12 & UC13 & UC14
    UC5 -.->|includes| UC6
    UC6 -.->|extends| UC7
    UC2 -.->|reads files from| Drive
    UC7 -.->|reads file from| Drive
    UC4 -.->|captions pictures with| Ollama
    UC5 -.->|embeds, searches, answers with| Ollama
    UC2 -.->|embeds with| Ollama
    UC15 -.->|runs every 2 h, no user action| System
```

| # | Use case | Where in the app | Milestone |
|---|---|---|---|
| UC1–UC3 | Register, scan/approve, manage documents | Ingestion page | 2, 3 |
| UC4 | Pick the picture-reading AI; re-read on switch | Ingestion page → Picture-reading AI | 7 |
| UC5 | Ask a question (hybrid retrieval, ReAct loop, citations) | Chat page | 4, 5 |
| UC6, UC7 | Reasoning + Sources; open cited document with highlight | Answer card, preview window | 5, 6, 7 |
| UC8 | Feedback | Answer card | 7 |
| UC9, UC10 | Chat memory; model picker | Chat page | 5, 7 |
| UC11 | Activity log and CSV export | Logs page | 8 |
| UC12 | Health | Health page | 1 |
| UC13, UC14 | Concepts page, theme toggle | Concepts page, menu | final |
| UC15 | Backups | `backup` service | 3 |
