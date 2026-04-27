-- Insert subscription plans
INSERT INTO subscription_plans (id, name, currency, period, description, features, recommended, pricing, limits, feature_flags, is_active, display_order) VALUES
('starter', 'Starter', '₦', '/month', 'Perfect for small businesses', 
  '["1 branch", "Up to 5 counters", "Up to 10 staff accounts", "Up to 5 devices", "5,000 tickets/month", "500 SMS credits", "500 email credits", "Email support", "Basic analytics"]',
  false,
  '{"monthly": 105000, "earlyAdopterMonthly": 10000, "implementationFee": 300000, "annualTotal": 1560000, "earlyAdopterAnnualTotal": 420000, "transactionFee": {"regular": 100, "vip": 150, "vvip": 200}, "addOns": {"extraBranch": 60000, "extraCounter": 7500, "extraSmsPer10": 2250}}',
  '{"branches": 1, "counters": 5, "staff": 10, "devices": 5, "ticketsPerMonth": 5000, "smsCredits": 500, "emailCredits": 500}',
  '{"analyticsLevel": "basic", "ussdEnabled": false, "priorityWallet": false, "revenueSplitAccess": false, "apiAccess": false, "dedicatedSupport": false, "customBranding": false, "slaGuarantee": false, "whiteLabel": false, "aiInsights": false}',
  true, 1),

('professional', 'Professional', '₦', '/month', 'For growing organizations', 
  '["Up to 3 branches", "Up to 15 counters", "Up to 50 staff accounts", "Up to 25 devices", "20,000 tickets/month", "2,000 SMS credits", "2,000 email credits", "Priority support", "Advanced analytics", "SMS notifications", "Custom branding"]',
  true,
  '{"monthly": 285000, "earlyAdopterMonthly": 40000, "implementationFee": 450000, "annualTotal": 3870000, "earlyAdopterAnnualTotal": 930000, "transactionFee": {"regular": 100, "vip": 150, "vvip": 200}, "addOns": {"extraBranch": 45000, "extraCounter": 6000, "extraSmsPer10": 2250}}',
  '{"branches": 3, "counters": 15, "staff": 50, "devices": 25, "ticketsPerMonth": 20000, "smsCredits": 2000, "emailCredits": 2000}',
  '{"analyticsLevel": "advanced", "ussdEnabled": true, "priorityWallet": true, "revenueSplitAccess": false, "apiAccess": true, "dedicatedSupport": false, "customBranding": true, "slaGuarantee": false, "whiteLabel": false, "aiInsights": false}',
  true, 2),

('enterprise', 'Enterprise', '₦', '/month', 'For large enterprises', 
  '["Up to 5+ branches", "Up to 30+ counters", "Unlimited staff accounts", "Unlimited devices", "75,000+ tickets/month", "5,000 SMS credits", "5,000 email credits", "24/7 dedicated support", "Enterprise analytics", "SMS & USSD notifications", "White-label solution", "SLA guarantee", "Full API access", "AI-powered insights"]',
  false,
  '{"monthly": 450000, "earlyAdopterMonthly": 150000, "implementationFee": 1200000, "annualTotal": 6600000, "earlyAdopterAnnualTotal": 3000000, "transactionFee": {"regular": 100, "vip": 150, "vvip": 200}, "addOns": {"extraBranch": 37500, "extraCounter": 4500, "extraSmsPer10": 2250}}',
  '{"branches": 5, "counters": 30, "staff": -1, "devices": -1, "ticketsPerMonth": 75000, "smsCredits": 5000, "emailCredits": 5000}',
  '{"analyticsLevel": "enterprise", "ussdEnabled": true, "priorityWallet": true, "revenueSplitAccess": true, "apiAccess": true, "dedicatedSupport": true, "customBranding": true, "slaGuarantee": true, "whiteLabel": true, "aiInsights": true}',
  true, 3);

-- Insert organization subscriptions
INSERT INTO organization_subscriptions (id, organization_id, plan_id, status, start_date, end_date, auto_renew) VALUES
('sub_001', 'org_qatalyst', 'enterprise', 'active', '2025-01-01 00:00:00', '2026-01-01 00:00:00', true),
('sub_002', 'org_firstbank', 'professional', 'active', '2025-06-01 00:00:00', '2026-06-01 00:00:00', true);

-- Insert sample organizations
INSERT INTO organizations (id, name, slug, tier, status) VALUES
  ('org_qatalyst', 'Qatalyst TechLabs', 'qatalyst', 'enterprise', 'active'),
  ('org_firstbank', 'First Bank Nigeria', 'firstbank', 'professional', 'active');

-- Insert sample users
INSERT INTO users (id, email, name, password_hash, role, organization_id, organization_name) VALUES
  ('usr_super_001', 'super@qatalyst.io', 'Super Administrator', '$2a$10$YWxU0j8j8j8j8j8j8j8j.example', 'super_admin', 'org_qatalyst', 'Qatalyst TechLabs'),
  ('usr_org_001', 'admin@firstbank.ng', 'First Bank Admin', '$2a$10$YWxU0j8j8j8j8j8j8j8j.example', 'org_admin', 'org_firstbank', 'First Bank Nigeria'),
  ('usr_staff_001', 'staff@firstbank.ng', 'Adebayo Okonkwo', '$2a$10$YWxU0j8j8j8j8j8j8j8j.example', 'staff', 'org_firstbank', 'First Bank Nigeria');

-- Insert sample branches
INSERT INTO branches (id, name, location, organization_id) VALUES
  ('br_vi_001', 'Victoria Island', 'Lagos, Nigeria', 'org_firstbank'),
  ('br_lekki_001', 'Lekki', 'Lagos, Nigeria', 'org_firstbank'),
  ('br_ikeja_001', 'Ikeja', 'Lagos, Nigeria', 'org_firstbank');

-- Insert sample services
INSERT INTO services (id, name, description, organization_id, estimated_time) VALUES
  ('svc_001', 'Account Opening', 'New customer account opening', 'org_firstbank', 20),
  ('svc_002', 'Loan Services', 'Loan inquiry and application', 'org_firstbank', 30),
  ('svc_003', 'Card Services', 'Debit/Credit card services', 'org_firstbank', 15),
  ('svc_004', 'Customer Support', 'General customer support', 'org_firstbank', 10);

-- Insert sample devices
INSERT INTO devices (id, name, type, organization_id, branch_id, status, firmware_version) VALUES
  ('dev_001', 'Kiosk - VI Branch', 'kiosk', 'org_firstbank', 'br_vi_001', 'online', '2.1.0'),
  ('dev_002', 'Display - VI Branch', 'display', 'org_firstbank', 'br_vi_001', 'online', '1.5.0'),
  ('dev_003', 'Counter Terminal - VI', 'counter_terminal', 'org_firstbank', 'br_vi_001', 'online', '3.0.0');
