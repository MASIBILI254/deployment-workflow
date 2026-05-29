-- Add service payment metadata fields to payments table
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_type VARCHAR(50) DEFAULT 'subscription';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS service_id VARCHAR(50);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS user_id VARCHAR(50);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS metadata JSONB;

-- Optional foreign key for service_id if your database supports it and it is safe to add.
-- ALTER TABLE payments ADD CONSTRAINT IF NOT EXISTS fk_payments_service FOREIGN KEY (service_id) REFERENCES services(id);

-- Create index for faster webhook lookup
CREATE INDEX IF NOT EXISTS idx_payments_tx_ref ON payments(tx_ref);
CREATE INDEX IF NOT EXISTS idx_payments_payment_type ON payments(payment_type);
CREATE INDEX IF NOT EXISTS idx_payments_service_id ON payments(service_id);
