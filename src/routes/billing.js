import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';

const router = express.Router();

// Get all subscription plans (public endpoint)
router.get('/plans', authenticateToken, async (req, res) => {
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
      return res.status(500).json({ error: 'Failed to fetch subscription plan' });
    }

    if (!plan) {
      return res.status(404).json({ error: 'Plan not found or inactive' });
    }
    //check if planId and orgId already exists in organization_subscriptions
    const { data: existingSub, error: existingSubError } = await supabase
      .from('organization_subscriptions')
      .select('*')
      .eq('plan_id', planId)
      .eq('organization_id', orgId)
      .maybeSingle();
    if (existingSubError && existingSubError.code !== 'PGRST116') {
      return res.status(500).json({ error: 'Failed to check existing subscription' });
    }
    if (existingSub) {
      return res.status(400).json({ error: 'Organization already subscribed to this plan' });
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
          end_date: new Date(new Date().setMonth(new Date().getMonth() + 12)), // 1 year subscription
          auto_renew: true
        }
      ])
      .select()
      .single();

    if (subscriptionError) {
      return res.status(500).json({ error: 'Failed to create organization subscription' });
    }

    res.status(201).json(subscription);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create organization subscription' });
  }
});

// Get billing info for the organization
router.get('/info/:orgId', authenticateToken, authorize( 'org_admin'), async (req, res) => {
  const { organizationId } = req.query;

  const orgId =  req.user.organizationId;

  if (req.user.organizationId !== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const { data: billingInfo, error } = await supabase
    .from('organization_subscriptions')
    .select(`status, start_date, end_date, auto_renew,
      subscription_plans (id, name, description,features, limits, pricing, feature_flags),
      organizations (id, name)
      `)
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


export default router;
