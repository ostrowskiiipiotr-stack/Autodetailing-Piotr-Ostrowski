-- Stock is counted in millilitres, grams and pieces, because a job needs only a little of a product
UPDATE costs SET stock_qty = ROUND(stock_qty * 1000, 3) WHERE stock_id IN (SELECT id FROM stock WHERE unit IN ('L', 'kg'));
UPDATE stock SET qty = ROUND(qty * 1000, 3), min_qty = ROUND(min_qty * 1000, 3), price = price / 1000, unit = CASE unit WHEN 'L' THEN 'ml' ELSE 'g' END WHERE unit IN ('L', 'kg');
UPDATE job_use SET qty = ROUND(qty * 1000, 3), unit = CASE unit WHEN 'L' THEN 'ml' ELSE 'g' END WHERE unit IN ('L', 'kg');
-- Content of one package, packages chosen for the next order (NULL: the app decides), page in the shop
ALTER TABLE stock ADD COLUMN pack REAL NOT NULL DEFAULT 1;
ALTER TABLE stock ADD COLUMN buy INTEGER;
ALTER TABLE stock ADD COLUMN link TEXT NOT NULL DEFAULT '';
UPDATE stock SET pack = 1000 WHERE unit IN ('ml', 'g');
-- Usual quantity of a product for one stage of work on a medium-sized car
CREATE TABLE recipes (
  stage TEXT NOT NULL,
  stock_id TEXT NOT NULL REFERENCES stock (id) ON DELETE CASCADE,
  qty REAL NOT NULL,
  PRIMARY KEY (stage, stock_id)
);
-- Car size as in bookings. used: the usual quantities were already taken from the stock.
ALTER TABLE jobs ADD COLUMN size INTEGER NOT NULL DEFAULT 1;
ALTER TABLE jobs ADD COLUMN used INTEGER NOT NULL DEFAULT 0;
UPDATE jobs SET used = 1 WHERE status = 'done';
-- Products of an order. They enter the stock once, when the order arrives.
CREATE TABLE order_items (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases (id) ON DELETE CASCADE,
  stock_id TEXT REFERENCES stock (id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  packs INTEGER NOT NULL,
  qty REAL NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  received INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX order_items_purchase ON order_items (purchase_id);
