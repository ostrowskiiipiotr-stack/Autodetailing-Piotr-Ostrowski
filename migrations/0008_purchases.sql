-- Register of the owner's tools
CREATE TABLE tools (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  serial TEXT NOT NULL DEFAULT '',
  date TEXT,
  price INTEGER NOT NULL DEFAULT 0,
  shop TEXT NOT NULL DEFAULT '',
  warranty TEXT,
  status TEXT NOT NULL DEFAULT 'used' CHECK (status IN ('used', 'repair', 'gone')),
  note TEXT NOT NULL DEFAULT '',
  purchase_id TEXT REFERENCES purchases (id) ON DELETE SET NULL
);
-- Receipts and orders. One that counts as a cost keeps its amount in "costs" as well.
CREATE TABLE purchases (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('receipt', 'order', 'other')),
  date TEXT NOT NULL,
  shop TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  number TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  delivered INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  cost_id TEXT REFERENCES costs (id) ON DELETE SET NULL
);
-- Photos and PDF files of any record. The triggers delete them together with it.
CREATE TABLE files (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  owner TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL
);
CREATE INDEX files_owner ON files (owner, owner_id);
CREATE TRIGGER files_of_tools AFTER DELETE ON tools BEGIN DELETE FROM files WHERE owner = 'tools' AND owner_id = OLD.id; END;
CREATE TRIGGER files_of_purchases AFTER DELETE ON purchases BEGIN DELETE FROM files WHERE owner = 'purchases' AND owner_id = OLD.id; END;
CREATE TRIGGER files_of_stock AFTER DELETE ON stock BEGIN DELETE FROM files WHERE owner = 'stock' AND owner_id = OLD.id; END;
CREATE TRIGGER files_of_costs AFTER DELETE ON costs BEGIN DELETE FROM files WHERE owner = 'costs' AND owner_id = OLD.id; END;
CREATE TRIGGER files_of_jobs AFTER DELETE ON jobs BEGIN DELETE FROM files WHERE owner = 'jobs' AND owner_id = OLD.id; END;
