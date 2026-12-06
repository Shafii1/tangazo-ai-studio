-- Idempotency store for provider webhooks (PostPeer, Settlo, ...).
CREATE TABLE IF NOT EXISTS webhook_events (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  event_type  TEXT,
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_events_provider
  ON webhook_events(provider, received_at);
