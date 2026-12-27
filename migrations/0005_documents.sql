ALTER TABLE jobs ADD COLUMN time TEXT NOT NULL DEFAULT '';
-- What a job really costs: working hours, hall per job and other costs in cents
ALTER TABLE jobs ADD COLUMN hours REAL NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN hall INTEGER NOT NULL DEFAULT 5000;
ALTER TABLE jobs ADD COLUMN other INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN warranty TEXT;
-- Cents for one unit (piece, litre, kilogram), taken from the last purchase
ALTER TABLE stock ADD COLUMN price REAL NOT NULL DEFAULT 0;
-- 0: an empty product that the owner does not want to buy again
ALTER TABLE stock ADD COLUMN remind INTEGER NOT NULL DEFAULT 1;
CREATE TABLE job_use (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  job_id TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  stock_id TEXT REFERENCES stock (id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty REAL NOT NULL,
  cost INTEGER NOT NULL
);
CREATE INDEX job_use_job ON job_use (job_id);
-- Signatures are SVG paths. Signed parts cannot be changed any more.
CREATE TABLE protocols (
  job_id TEXT PRIMARY KEY REFERENCES jobs (id) ON DELETE CASCADE,
  arrival TEXT NOT NULL DEFAULT '{}',
  arrival_at TEXT,
  handover TEXT NOT NULL DEFAULT '{}',
  handover_at TEXT
);
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  job_id TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  part TEXT NOT NULL CHECK (part IN ('arrival', 'handover')),
  data TEXT NOT NULL
);
CREATE INDEX photos_job ON photos (job_id);
