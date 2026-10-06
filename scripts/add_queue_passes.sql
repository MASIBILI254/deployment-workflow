-- =====================================================
-- QUEUEPASS COMMERCIAL MODEL TABLES
-- Run this after financial_schema.sql to add QueuePass tables
-- =====================================================

-- QueuePass Catalogue table (customer-facing products)
CREATE TABLE IF NOT EXISTS queue_passes (
  id VARCHAR(50) PRIMARY KEY,
  organization_id VARCHAR(50),  -- NULL = global default pass, otherwise org-specific
  name VARCHAR(100) NOT NULL,   -- "Quick Pass", "Easy Pass", "Smart Pass", "Premium Pass"
  description TEXT,
  price DECIMAL(15, 2) NOT NULL,  -- Amount in NGN
  currency VARCHAR(10) DEFAULT 'NGN',
  credits_granted DECIMAL(15, 2) NOT NULL,  -- Base credits customer receives
  bonus_credits DECIMAL(15, 2) DEFAULT 0,   -- Bonus credits (e.g., 5% extra)
  display_order INTEGER DEFAULT 0,
  is_popular BOOLEAN DEFAULT false,  -- Mark as "Most Popular"
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Service Credit Configuration table (per-org credit pricing)
-- Allows each organization to define how many credits each service tier costs
CREATE TABLE IF NOT EXISTS service_credit_config (
  id VARCHAR(50) PRIMARY KEY,
  organization_id VARCHAR(50) NOT NULL,
  service_id VARCHAR(50),  -- If service-specific, otherwise NULL for tier defaults
  branch_id VARCHAR(50),   -- If branch-specific, otherwise NULL
  service_type VARCHAR(50) NOT NULL,  -- 'standard', 'vip', 'vvip', or custom type
  credit_cost DECIMAL(15, 2) NOT NULL,  -- Number of credits this service costs
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (service_id) REFERENCES services(id),
  FOREIGN KEY (branch_id) REFERENCES branches(id)
);

-- QueuePass Purchases table (purchase tracking)
CREATE TABLE IF NOT EXISTS queue_pass_purchases (
  id VARCHAR(50) PRIMARY KEY,
  user_id VARCHAR(50) NOT NULL,
  pass_id VARCHAR(50) NOT NULL,
  organization_id VARCHAR(50),  -- Org that sold this pass (if org-specific)
  flutterwave_reference VARCHAR(100),  -- Payment reference
  amount_paid DECIMAL(15, 2) NOT NULL,  -- Amount paid in NGN
  credits_granted DECIMAL(15, 2) NOT NULL,  -- Base credits granted
  bonus_credits DECIMAL(15, 2) DEFAULT 0,  -- Bonus credits granted
  total_credits DECIMAL(15, 2) NOT NULL,  -- Total = credits + bonus
  status VARCHAR(50) DEFAULT 'pending',  -- pending, completed, failed, refunded
  payment_method VARCHAR(50) DEFAULT 'flutterwave',
  purchased_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP,
  failed_at TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (pass_id) REFERENCES queue_passes(id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_queue_passes_organization ON queue_passes(organization_id);
CREATE INDEX IF NOT EXISTS idx_queue_passes_active ON queue_passes(is_active);
CREATE INDEX IF NOT EXISTS idx_service_credit_config_org ON service_credit_config(organization_id);
CREATE INDEX IF NOT EXISTS idx_service_credit_config_service ON service_credit_config(service_id);
CREATE INDEX IF NOT EXISTS idx_service_credit_config_branch ON service_credit_config(branch_id);
CREATE INDEX IF NOT EXISTS idx_queue_pass_purchases_user ON queue_pass_purchases(user_id);
CREATE INDEX IF NOT EXISTS idx_queue_pass_purchases_pass ON queue_pass_purchases(pass_id);
CREATE INDEX IF NOT EXISTS idx_queue_pass_purchases_status ON queue_pass_purchases(status);
CREATE INDEX IF NOT EXISTS idx_queue_pass_purchases_ref ON queue_pass_purchases(flutterwave_reference);

-- =====================================================
-- SEED DATA: Global Default QueuePasses
-- =====================================================

INSERT INTO queue_passes (id, name, description, price, credits_granted, bonus_credits, display_order, is_popular, is_active) VALUES
(
  'pass_free',
  'Free Pass',
  'No-cost queue access available only from the kiosk',
  0,
  0,
  0,
  0,
  false,
  true
),
(
  'pass_quick',
  'Quick Pass',
  'Get started with queue management',
  100,
  1,
  0,
  1,
  false,
  true
),
(
  'pass_easy',
  'Easy Pass',
  'Standard priority access',
  300,
  3,
  0,
  2,
  false,
  true
),
(
  'pass_smart',
  'Smart Pass',
  'Popular choice with bonus credits',
  500,
  5,
  0,
  3,
  true,
  true
),
(
  'pass_premium',
  'Premium Pass',
  'Maximum priority and benefits',
  1000,
  10,
  0,
  4,
  false,
  true
) ON CONFLICT (id) DO NOTHING;

-- =====================================================
-- SEED DATA: Default Service Credit Configuration
-- For organizations that don't override, use these defaults
-- =====================================================

-- Insert default config for standard organization (if exists)
INSERT INTO service_credit_config (id, organization_id, service_type, credit_cost, is_active) 
SELECT 
  CONCAT('config_', org.id, '_free'),
  org.id,
  'free',
  0,
  true
FROM organizations org
WHERE NOT EXISTS (
  SELECT 1 FROM service_credit_config scc WHERE scc.organization_id = org.id AND scc.service_type = 'free'
)
ON CONFLICT DO NOTHING;

INSERT INTO service_credit_config (id, organization_id, service_type, credit_cost, is_active) 
SELECT 
  CONCAT('config_', org.id, '_quick'),
  org.id,
  'quick',
  1,
  true
FROM organizations org
WHERE NOT EXISTS (
  SELECT 1 FROM service_credit_config scc WHERE scc.organization_id = org.id AND scc.service_type = 'quick'
)
ON CONFLICT DO NOTHING;

INSERT INTO service_credit_config (id, organization_id, service_type, credit_cost, is_active) 
SELECT 
  CONCAT('config_', org.id, '_easy'),
  org.id,
  'easy',
  3,
  true
FROM organizations org
WHERE NOT EXISTS (
  SELECT 1 FROM service_credit_config scc WHERE scc.organization_id = org.id AND scc.service_type = 'easy'
)
ON CONFLICT DO NOTHING;

INSERT INTO service_credit_config (id, organization_id, service_type, credit_cost, is_active) 
SELECT 
  CONCAT('config_', org.id, '_smart'),
  org.id,
  'smart',
  5,
  true
FROM organizations org
WHERE NOT EXISTS (
  SELECT 1 FROM service_credit_config scc WHERE scc.organization_id = org.id AND scc.service_type = 'smart'
)
ON CONFLICT DO NOTHING;

INSERT INTO service_credit_config (id, organization_id, service_type, credit_cost, is_active) 
SELECT 
  CONCAT('config_', org.id, '_premium'),
  org.id,
  'premium',
  10,
  true
FROM organizations org
WHERE NOT EXISTS (
  SELECT 1 FROM service_credit_config scc WHERE scc.organization_id = org.id AND scc.service_type = 'premium'
)
ON CONFLICT DO NOTHING;
