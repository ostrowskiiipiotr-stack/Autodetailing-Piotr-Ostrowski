-- Automatic e-mails that the customer already got for this request: 'received', 'confirmed', 'cancelled', separated by commas
ALTER TABLE bookings ADD COLUMN mailed TEXT NOT NULL DEFAULT '';
