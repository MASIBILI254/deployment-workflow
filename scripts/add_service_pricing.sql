-- Add pricing column to services table if not exists
-- This script adds service pricing support for payment processing

ALTER TABLE services ADD COLUMN IF NOT EXISTS price DECIMAL(15, 2) DEFAULT 0;
ALTER TABLE services ADD COLUMN IF NOT EXISTS currency VARCHAR(10) DEFAULT 'NGN';
ALTER TABLE services ADD COLUMN IF NOT EXISTS branch_id VARCHAR(50);

-- Add foreign key constraint for branch_id if not exists
ALTER TABLE services ADD CONSTRAINT IF NOT EXISTS fk_services_branch 
  FOREIGN KEY (branch_id) REFERENCES branches(id);

-- Add service payment tracking to transactions metadata
-- The metadata column already exists and supports JSONB for storing payment details

-- Create index for service lookups
CREATE INDEX IF NOT EXISTS idx_services_org_branch ON services(organization_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_services_status ON services(status);
