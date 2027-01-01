-- Additive migration v2 for Full-Stack Rust 2FA Mail Vault.
-- Preserves all existing rows in accounts, login_attempts, and vault_settings.

CREATE TABLE IF NOT EXISTS vault_settings (
  key TEXT PRIMARY KEY,
  value_enc TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'shield',
  color TEXT NOT NULL DEFAULT '#9156ff',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS account_versions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  payload_enc TEXT NOT NULL,
  status TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  reason TEXT NOT NULL DEFAULT 'update',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_account_versions_acc_time
  ON account_versions (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  target_id TEXT,
  ip_hash TEXT,
  user_agent TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_time
  ON audit_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS snapshots (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  storage TEXT NOT NULL DEFAULT 'd1',
  r2_key TEXT,
  payload_enc TEXT,
  account_count INTEGER NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_snapshots_time
  ON snapshots (created_at DESC);

CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  credential_id TEXT NOT NULL UNIQUE,
  public_key_cose TEXT NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL,
  transports TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS one_time_shares (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  payload_enc TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  max_views INTEGER NOT NULL DEFAULT 1,
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Extend accounts table non-destructively (run each safely once).
ALTER TABLE accounts ADD COLUMN space_id TEXT;
ALTER TABLE accounts ADD COLUMN service_type TEXT NOT NULL DEFAULT 'google';
ALTER TABLE accounts ADD COLUMN deleted_at INTEGER;
ALTER TABLE accounts ADD COLUMN last_checked_at INTEGER;
ALTER TABLE accounts ADD COLUMN is_decoy INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_accounts_space_deleted
  ON accounts (deleted_at, space_id, pinned DESC, updated_at DESC);
