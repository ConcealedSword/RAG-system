-- Health page history bars: one row per service per periodic check. Safe to re-run.
CREATE TABLE IF NOT EXISTS health_checks (
    id BIGSERIAL PRIMARY KEY,
    service TEXT NOT NULL,
    ok BOOLEAN NOT NULL,
    latency_ms INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_health_checks_service_time ON health_checks(service, created_at DESC);
