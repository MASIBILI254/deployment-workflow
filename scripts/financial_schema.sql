-- =====================================================
-- FINANCIAL & PRIORITY SYSTEM TABLES
-- Run this after schema.sql to add new tables
-- =====================================================

-- Wallets table (user priority credits)
CREATE TABLE IF NOT EXISTS wallets (
  id VARCHAR(50) PRIMARY KEY,
  user_id VARCHAR(50) NOT NULL,
  organization_id VARCHAR(50),
  balance DECIMAL(15, 2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'NGN',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Transactions table (financial ledger)
CREATE TABLE IF NOT EXISTS transactions (
  id VARCHAR(50) PRIMARY KEY,
  user_id VARCHAR(50),
  ticket_id VARCHAR(50),
  type VARCHAR(50) NOT NULL,
  amount DECIMAL(15, 2) NOT NULL,
  currency VARCHAR(10) DEFAULT 'NGN',
  status VARCHAR(50) DEFAULT 'PENDING',
  payment_method VARCHAR(50),
  reference VARCHAR(100),
  description TEXT,
  metadata JSONB,
  priority_type VARCHAR(20),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP,
  failed_at TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (ticket_id) REFERENCES tickets(id)
);

-- Payouts table (organization revenue payouts)
CREATE TABLE IF NOT EXISTS payouts (
  id VARCHAR(50) PRIMARY KEY,
  organization_id VARCHAR(50) NOT NULL,
  amount DECIMAL(15, 2) NOT NULL,
  currency VARCHAR(10) DEFAULT 'NGN',
  status VARCHAR(50) DEFAULT 'PENDING',
  bank_details JSONB,
  payout_reference VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Subscription Plans table
CREATE TABLE IF NOT EXISTS subscription_plans (
  id VARCHAR(50) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(50) UNIQUE NOT NULL,
  description TEXT,
  currency VARCHAR(10) DEFAULT 'NGN',
  period VARCHAR(20) DEFAULT 'monthly',
  pricing JSONB,
  limits JSONB,
  features JSONB,
  feature_flags JSONB,
  is_active BOOLEAN DEFAULT true,
  recommended BOOLEAN DEFAULT false,
  display_order INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Add priority_enabled column to branches if not exists
ALTER TABLE branches ADD COLUMN IF NOT EXISTS priority_enabled BOOLEAN DEFAULT true;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS restricted_hours JSONB;

-- Add priority columns to tickets if not exists
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS priority VARCHAR(20);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS position INTEGER;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS priority_upgraded_at TIMESTAMP;

-- Add subscription columns to organizations if not exists
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_plan_id VARCHAR(50);
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_status VARCHAR(50) DEFAULT 'inactive';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_start_date TIMESTAMP;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_end_date TIMESTAMP;

-- Create indexes for financial tables
CREATE INDEX IF NOT EXISTS idx_wallets_user ON wallets(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_org ON transactions(organization_id);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_reference ON transactions(reference);
CREATE INDEX IF NOT EXISTS idx_transactions_ticket ON transactions(ticket_id);
CREATE INDEX IF NOT EXISTS idx_payouts_org ON payouts(organization_id);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON payouts(status);

-- =====================================================
-- SEED DATA: Subscription Plans
-- =====================================================

INSERT INTO subscription_plans (id, name, slug, description, currency, period, pricing, limits, features, feature_flags, is_active, recommended, display_order) VALUES
(
  'plan_starter', 
  'Starter', 
  'starter', 
  'Perfect for small branches with basic queue management needs',
  'NGN', 
  'monthly',
  '{"monthly": 50000, "yearly": 500000}',
  '{"branches": 1, "counters": 3, "staff": 5, "devices": 5, "queuesPerDay": 500}',
  '["Queue Management", "Basic Analytics", "Email Support", "Mobile App Access"]',
  '{"priority": false, "apiAccess": false, "customBranding": false}',
  true,
  false,
  1
),
(
  'plan_professional', 
  'Professional', 
  'professional', 
  'For growing organizations with multiple branches',
  'NGN', 
  'monthly',
  '{"monthly": 150000, "yearly": 1500000}',
  '{"branches": 5, "counters": 15, "staff": 25, "devices": 25, "queuesPerDay": 5000}',
  '["Queue Management", "Advanced Analytics", "Priority Support", "Mobile App Access", "Priority Upgrades", "API Access"]',
  '{"priority": true, "apiAccess": true, "customBranding": false}',
  true,
  true,
  2
),
(
  'plan_enterprise', 
  'Enterprise', 
  'enterprise', 
  'Full-featured solution for large organizations',
  'NGN', 
  'monthly',
  '{"monthly": 500000, "yearly": 5000000}',
  '{"branches": 999, "counters": 999, "staff": 999, "devices": 999, "queuesPerDay": 999999}',
  '["Queue Management", "Advanced Analytics", "24/7 Priority Support", "Mobile App Access", "Priority Upgrades", "API Access", "Custom Branding", "Dedicated Account Manager", "SLA"]',
  '{"priority": true, "apiAccess": true, "customBranding": true}',
  true,
  false,
  3
) ON CONFLICT (slug) DO NOTHING;

-- =====================================================
-- SEED DATA: Sample Wallets
-- =====================================================

INSERT INTO wallets (id, user_id, organization_id, balance, currency) VALUES
  ('wal_001', 'usr_super_001', 'org_qatalyst', 0, 'NGN'),
  ('wal_002', 'usr_org_001', 'org_firstbank', 0, 'NGN'),
  ('wal_003', 'usr_staff_001', 'org_firstbank', 0, 'NGN')
ON CONFLICT DO NOTHING;