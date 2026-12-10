-- Clamp pre-existing 14-day sessions to 24 hours from creation.
UPDATE sessions SET expires_at = MIN(expires_at, created_at + 86400000);
DELETE FROM sessions WHERE expires_at <= CAST(strftime('%s','now') AS INTEGER) * 1000;
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  name TEXT NOT NULL,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL CHECK(counter >= 0),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX passkeys_origin ON passkeys(origin);
CREATE TABLE passkey_challenges (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('register','login')),
  origin TEXT NOT NULL,
  challenge TEXT NOT NULL,
  session_hash TEXT,
  ip_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK((kind='register' AND session_hash IS NOT NULL) OR (kind='login' AND session_hash IS NULL))
);
CREATE INDEX passkey_challenges_expiry ON passkey_challenges(expires_at);
CREATE INDEX passkey_challenges_ip ON passkey_challenges(ip_hash);
