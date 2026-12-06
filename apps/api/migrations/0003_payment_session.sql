ALTER TABLE payments ADD COLUMN provider_session_id TEXT;
CREATE INDEX IF NOT EXISTS idx_payments_session
  ON payments(provider, provider_session_id);
