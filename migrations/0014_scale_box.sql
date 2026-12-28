-- 1: small bottles such as coatings, which belong on the small plate of the scale
ALTER TABLE containers ADD COLUMN fine INTEGER NOT NULL DEFAULT 0;
