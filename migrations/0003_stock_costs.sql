CREATE TABLE stock (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 0,
  min_qty REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE costs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  text TEXT NOT NULL,
  amount INTEGER NOT NULL,
  stock_id TEXT REFERENCES stock (id) ON DELETE SET NULL,
  stock_qty REAL
);
CREATE INDEX costs_date ON costs (date);
