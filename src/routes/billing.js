import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';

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
//create subscription plan (Super Admin only)
router.post('/plans', authenticateToken, authorize('org_admin'), async (req, res) => {
  const { name, currency, period, description, features, recommended, pricing, limits, featureFlags } = req.body;
  if (!name || !currency || !period || !description || !features || !pricing || !limits) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const planId = generateId('plan');
  try {
    const { data: newPlan, error } = await supabase
      .from('subscription_plans')
      .insert([
        {
          id: planId,
          name: name,
          currency: currency,
          period: period,
          description: description,
          features: Array.isArray(features) ? JSON.stringify(features) : features,
          recommended: recommended,
          pricing: Array.isArray(pricing) ? JSON.stringify(pricing) : pricing,
          limits: Array.isArray(limits) ? JSON.stringify(limits) : limits,
          feature_flags: Array.isArray(featureFlags) ? JSON.stringify(featureFlags) : featureFlags,
          is_active: true
        }
      ])
      .select()
      .single();

    if (error) {
      console.error('Error creating subscription plan:', error);
      return res.status(500).json({ error: 'Failed to create subscription plan' });
    }
    console.log('Created new subscription plan:', newPlan);
    res.status(201).json(newPlan);
  } catch (error) {
    console.error('Error creating subscription plan:', error);
    res.status(500).json({ error: 'Failed to create subscription plan' });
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
// create organization subscription
router.post('/subscribe', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { planId } = req.body;

  if (!planId) {
    return res.status(400).json({ error: 'Plan ID is required' });
  }
  const orgId = req.user.organizationId;

  if (req.user.organizationId !== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  const subId = generateId('sub');
  try {
    // Check if the plan exists and is active
    const { data: plan, error: planError } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', planId)
      .eq('is_active', true)
      .single();

    if (planError) {
      console.error('Error fetching subscription plan:', planError);
      return res.status(500).json({ error: 'Failed to fetch subscription plan' });
    }

    if (!plan) {
      return res.status(404).json({ error: 'Plan not found or inactive' });
    }

    // Create the organization subscription
    const { data: subscription, error: subscriptionError } = await supabase
      .from('organization_subscriptions')
      .insert([
        {
          id: subId,
          organization_id: orgId,
          plan_id: planId,
          status: 'active',
          start_date: new Date(),
          end_date: null,
          auto_renew: true
        }
      ])
      .single();

    if (subscriptionError) {
      console.error('Error creating organization subscription:', subscriptionError);
      return res.status(500).json({ error: 'Failed to create organization subscription' });
    }

    res.status(201).json(subscription);
  } catch (error) {
    console.error('Error creating organization subscription:', error);
    res.status(500).json({ error: 'Failed to create organization subscription' });
  }
});

// Get billing info for the organization
router.get('/info', authenticateToken, authorize( 'org_admin'), async (req, res) => {
  const { organizationId } = req.query;

  const orgId =  req.user.organizationId;

  if (req.user.organizationId !== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const { data: billingInfo, error } = await supabase
    .from('organization_subscriptions')
    .select(`*, subscription_plans (name, description,features, limits, pricing, feature_flags)`)
    .eq('organization_id', orgId)
    .maybeSingle();

  if (error) {
    console.error('Error fetching billing info:', error);
    return res.status(500).json({ error: 'Failed to fetch billing info' });
  }
  if (!billingInfo) {
  return res.status(404).json({ message: "No billing info found" });
}

  res.json(billingInfo);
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
