CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'done', 'cancelled')),
  date TEXT NOT NULL,
  daytime TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL,
  service TEXT NOT NULL,
  size INTEGER NOT NULL,
  cond INTEGER NOT NULL,
  price_low INTEGER,
  price_high INTEGER,
  car TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT ''
);
CREATE INDEX bookings_date ON bookings (date, status);
CREATE TABLE blocked_days (date TEXT PRIMARY KEY);
CREATE TABLE credentials (id TEXT PRIMARY KEY, public_key TEXT NOT NULL, counter INTEGER NOT NULL, transports TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE challenges (challenge TEXT PRIMARY KEY, kind TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE setup_codes (code_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE push_subscriptions (endpoint TEXT PRIMARY KEY, created_at TEXT NOT NULL);
