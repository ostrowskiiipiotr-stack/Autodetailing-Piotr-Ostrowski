-- Bottles and canisters that are put on the scale. They hold a part of the stock, so filling a bottle changes no stock.
CREATE TABLE containers (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  stock_id TEXT NOT NULL REFERENCES stock (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('bottle', 'canister')),
  label TEXT NOT NULL DEFAULT '',
  -- Serial number of the NFC tag
  tag TEXT UNIQUE,
  -- Grams of the empty container, 0: unknown
  tare REAL NOT NULL DEFAULT 0,
  -- Parts of water for one part of concentrate, 0: undiluted
  water REAL NOT NULL DEFAULT 0,
  -- Grams of one millilitre of the concentrate
  density REAL NOT NULL DEFAULT 1,
  -- Grams with the container, from the last weighing
  weight REAL NOT NULL
);
-- qty: concentrate that was used, or for a control the change of the stock
CREATE TABLE weighings (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  container_id TEXT NOT NULL REFERENCES containers (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('use', 'refill', 'control')),
  job_id TEXT REFERENCES jobs (id) ON DELETE SET NULL,
  use_id TEXT REFERENCES job_use (id) ON DELETE SET NULL,
  before REAL NOT NULL,
  after REAL NOT NULL,
  qty REAL NOT NULL DEFAULT 0
);
CREATE INDEX weighings_container ON weighings (container_id, created_at);
-- usual: estimated by the app, weighed: from the scale, empty: written by hand
ALTER TABLE job_use ADD COLUMN source TEXT NOT NULL DEFAULT '';
