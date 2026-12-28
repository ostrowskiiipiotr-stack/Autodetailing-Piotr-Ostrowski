-- Number of the product in the shop, for orders by e-mail
ALTER TABLE stock ADD COLUMN code TEXT NOT NULL DEFAULT '';
