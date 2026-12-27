-- Daily totals only. "seen" holds hashes made with a random salt that is replaced every day.
CREATE TABLE stats (
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, kind, value)
) WITHOUT ROWID;
CREATE TABLE seen (hash TEXT PRIMARY KEY) WITHOUT ROWID;
