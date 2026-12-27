CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  street TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES clients (id),
  booking_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done')),
  date TEXT NOT NULL,
  car TEXT NOT NULL,
  plate TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX jobs_date ON jobs (date);
CREATE INDEX jobs_client ON jobs (client_id);
-- Invoices are never changed or deleted. "data" is a copy of everything printed on them.
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  year INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  number TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'invoice' CHECK (kind IN ('invoice', 'storno')),
  job_id TEXT NOT NULL REFERENCES jobs (id),
  date TEXT NOT NULL,
  total INTEGER NOT NULL,
  data TEXT NOT NULL,
  cancelled_by TEXT,
  paid_at TEXT,
  paid_how TEXT,
  UNIQUE (year, seq)
);
CREATE UNIQUE INDEX invoices_job ON invoices (job_id) WHERE kind = 'invoice' AND cancelled_by IS NULL;
