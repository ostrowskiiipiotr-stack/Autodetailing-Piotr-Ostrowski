-- What the shop's e-mails say about an order: '' (written down by the owner), 'unpaid', 'paid' or 'cancelled'
ALTER TABLE purchases ADD COLUMN status TEXT NOT NULL DEFAULT '';
