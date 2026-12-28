-- Where the product stands, when the package in use was opened, and how long it keeps after that (0: no limit)
ALTER TABLE stock ADD COLUMN place TEXT NOT NULL DEFAULT '';
ALTER TABLE stock ADD COLUMN opened TEXT;
ALTER TABLE stock ADD COLUMN keep_months INTEGER NOT NULL DEFAULT 0;
-- Millilitres that fit into the bottle, 0: unknown
ALTER TABLE containers ADD COLUMN volume REAL NOT NULL DEFAULT 0;
