-- Part of a day that a job takes: 0.5 when two such cars fit into one day
ALTER TABLE bookings ADD COLUMN share REAL NOT NULL DEFAULT 1;
ALTER TABLE jobs ADD COLUMN share REAL NOT NULL DEFAULT 1;
