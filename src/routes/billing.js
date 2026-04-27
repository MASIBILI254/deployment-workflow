import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, authorize } from '../middleware/auth.js';

const router = express.Router();

// Get all subscription plans (public endpoint)
router.get('/plans', async (req, res) => {
  try {
    const { data: plans, error } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('is_active', true)
      .order('display_order', { ascending: true });

    if (error) throw error;

    // Transform the data to match the expected format
    const transformedPlans = plans.map(plan => ({
      id: plan.id,
      name: plan.name,
      currency: plan.currency,
      period: plan.period,
      description: plan.description,
      features: typeof plan.features === 'string' ? JSON.parse(plan.features) : plan.features,
      recommended: plan.recommended,
      pricing: typeof plan.pricing === 'string' ? JSON.parse(plan.pricing) : plan.pricing,
      limits: typeof plan.limits === 'string' ? JSON.parse(plan.limits) : plan.limits,
      featureFlags: typeof plan.feature_flags === 'string' ? JSON.parse(plan.feature_flags) : plan.feature_flags,
    }));

    res.json(transformedPlans);
  } catch (error) {
    console.error('Error fetching subscription plans:', error);
    res.status(500).json({ error: 'Failed to fetch subscription plans' });
  }
});

// Get a specific subscription plan by ID
router.get('/plans/:planId', async (req, res) => {
  try {
    const { planId } = req.params;

    const { data: plan, error } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', planId)
      .eq('is_active', true)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return res.status(404).json({ error: 'Plan not found' });
      }
      throw error;
    }

    // Transform the data to match the expected format
    const transformedPlan = {
      id: plan.id,
      name: plan.name,
      currency: plan.currency,
      period: plan.period,
      description: plan.description,
      features: typeof plan.features === 'string' ? JSON.parse(plan.features) : plan.features,
      recommended: plan.recommended,
      pricing: typeof plan.pricing === 'string' ? JSON.parse(plan.pricing) : plan.pricing,
      limits: typeof plan.limits === 'string' ? JSON.parse(plan.limits) : plan.limits,
      featureFlags: typeof plan.feature_flags === 'string' ? JSON.parse(plan.feature_flags) : plan.feature_flags,
    };

    res.json(transformedPlan);
  } catch (error) {
    console.error('Error fetching subscription plan:', error);
    res.status(500).json({ error: 'Failed to fetch subscription plan' });
  }
});

// Get billing info
router.get('/info', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { organizationId } = req.query;

  const orgId = organizationId || req.user.organizationId;

  if (req.user.organizationId !== orgId && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  res.json({
    organizationId: orgId,
    subscriptionTier: 'professional',
    subscriptionStatus: 'active',
    renewalDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    monthlyUsage: {
      tickets: 15200,
      limit: 20000,
    },
    pricing: {
      monthly: 285000,
      priorityTickets: 5,
      addons: 30000,
    },
  });
});

// Get invoices
router.get('/invoices', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { organizationId } = req.query;

  const orgId = organizationId || req.user.organizationId;

  if (req.user.organizationId !== orgId && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  res.json([
    {
      id: 'inv_001',
      date: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
      amount: 315000,
      status: 'paid',
      items: [
        { description: 'Monthly subscription', amount: 285000 },
        { description: 'Priority tickets', amount: 30000 },
      ],
    },
    {
      id: 'inv_002',
      date: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      amount: 315000,
      status: 'paid',
      items: [
        { description: 'Monthly subscription', amount: 285000 },
        { description: 'Priority tickets', amount: 30000 },
      ],
    },
  ]);
});

// Get subscription details
router.get('/subscription', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { organizationId } = req.query;

  const orgId = organizationId || req.user.organizationId;

  if (req.user.organizationId !== orgId && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  res.json({
    id: 'sub_001',
    organizationId: orgId,
    tier: 'professional',
    status: 'active',
    startDate: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString(),
    renewalDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    features: [
      'Queue Management',
      'Real-time Monitoring',
      'Analytics & Reports',
      'Staff Management',
      'Device Management',
      'Audit Logs',
    ],
    limits: {
      branches: 10,
      staff: 50,
      devices: 100,
      queuesPerDay: 20000,
    },
  });
});

export default router;
