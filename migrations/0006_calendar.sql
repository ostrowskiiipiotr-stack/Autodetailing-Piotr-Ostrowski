-- A job can take several days in a row, counted from its date
ALTER TABLE bookings ADD COLUMN days INTEGER NOT NULL DEFAULT 1;
ALTER TABLE jobs ADD COLUMN days INTEGER NOT NULL DEFAULT 1;
-- Days off work on which the owner takes cars although the weekday is normally closed
CREATE TABLE extra_days (date TEXT PRIMARY KEY);
