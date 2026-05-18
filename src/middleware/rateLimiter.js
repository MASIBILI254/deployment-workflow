import { supabase } from '../config/supabase.js';

// Rate limit configuration
const RATE_LIMITS = {
  priority: {
    VIP: { maxPurchases: 3, windowMinutes: 60 }, 
    VVIP: { maxPurchases: 2, windowMinutes: 60 }, 
  },
};

/**
 * Check if user has exceeded rate limit for priority purchases
 */
export const checkRateLimit = async (userId, priorityType) => {
  try {
    const limitConfig = RATE_LIMITS.priority[priorityType];
    
    if (!limitConfig) {
      return { allowed: true };
    }

    const windowStart = new Date();
    windowStart.setMinutes(windowStart.getMinutes() - limitConfig.windowMinutes);

    // Count recent purchases
    const { data: purchases, error } = await supabase
      .from('transactions')
      .select('id, created_at')
      .eq('user_id', userId)
      .eq('type', 'PRIORITY_PURCHASE')
      .eq('priority_type', priorityType)
      .eq('status', 'COMPLETED')
      .gte('created_at', windowStart.toISOString());

    if (error) throw error;

    const purchaseCount = purchases?.length || 0;
    const remaining = limitConfig.maxPurchases - purchaseCount;

    if (purchaseCount >= limitConfig.maxPurchases) {
      const oldestPurchase = purchases?.[purchases.length - 1];
      const retryAfter = oldestPurchase 
        ? Math.ceil((new Date(oldestPurchase.created_at).getTime() + limitConfig.windowMinutes * 60 * 1000 - Date.now()) / 1000)
        : limitConfig.windowMinutes * 60;

      return {
        allowed: false,
        message: `You have reached the maximum ${limitConfig.maxPurchases} ${priorityType} purchases per hour. Please try again later.`,
        retryAfter,
        limit: limitConfig.maxPurchases,
        used: purchaseCount,
        remaining: 0,
      };
    }

    return {
      allowed: true,
      limit: limitConfig.maxPurchases,
      used: purchaseCount,
      remaining,
    };

  } catch (error) {
    console.error('Rate limit check error:', error);
    // On error, allow the request (fail open)
    return { allowed: true };
  }
};

/**
 * Check global rate limit (all priority purchases)
 */
export const checkGlobalRateLimit = async (userId) => {
  try {
    const windowStart = new Date();
    windowStart.setMinutes(windowStart.getMinutes() - 60);

    const { data: purchases, error } = await supabase
      .from('transactions')
      .select('id')
      .eq('user_id', userId)
      .eq('type', 'PRIORITY_PURCHASE')
      .eq('status', 'COMPLETED')
      .gte('created_at', windowStart.toISOString());

    if (error) throw error;

    const totalPurchases = purchases?.length || 0;
    const globalLimit = 5; // 5 total priority purchases per hour

    if (totalPurchases >= globalLimit) {
      return {
        allowed: false,
        message: 'You have reached your hourly priority purchase limit. Please try again later.',
        retryAfter: 3600,
      };
    }

    return { allowed: true };

  } catch (error) {
    console.error('Global rate limit check error:', error);
    return { allowed: true };
  }
};

/**
 * Check if queue is restricted for priority
 */
export const checkQueueRestrictions = async (queueId) => {
  try {
    // Get branch/queue settings
    const { data: branch, error } = await supabase
      .from('branches')
      .select('*')
      .eq('id', queueId)
      .single();

    if (error || !branch) {
      return { restricted: false };
    }

    // Check if priority is disabled for this queue
    if (branch.priority_enabled === false || branch.priority_enabled === 'false') {
      return {
        restricted: true,
        reason: 'PRIORITY_DISABLED',
        message: 'Priority upgrades are not available for this queue.',
      };
    }

    // Check restricted hours
    if (branch.restricted_hours) {
      const now = new Date();
      const currentHour = now.getHours();
      const restrictedHours = JSON.parse(branch.restricted_hours);
      
      if (restrictedHours.includes(currentHour)) {
        return {
          restricted: true,
          reason: 'RESTRICTED_HOURS',
          message: 'Priority upgrades are not available during these hours.',
        };
      }
    }

    return { restricted: false };

  } catch (error) {
    console.error('Check queue restrictions error:', error);
    return { restricted: false };
  }
};

/**
 * Check subscription limits for priority purchases
 */
export const checkSubscriptionLimits = async (organizationId) => {
  try {
    // Get organization's subscription
    const { data: org, error } = await supabase
      .from('organizations')
      .select('*, subscription_plans!inner(*)')
      .eq('id', organizationId)
      .single();

    if (error || !org) {
      return { allowed: false, reason: 'ORGANIZATION_NOT_FOUND' };
    }

    // Check if subscription is active
    if (org.status !== 'active') {
      return {
        allowed: false,
        reason: 'SUBSCRIPTION_INACTIVE',
        message: 'Your subscription is not active.',
      };
    }

    // Check plan limits
    const plan = org.subscription_plans;
    if (plan && plan.priority_enabled === false) {
      return {
        allowed: false,
        reason: 'PLAN_PRIORITY_DISABLED',
        message: 'Priority upgrades are not included in your subscription plan.',
      };
    }

    return { allowed: true };

  } catch (error) {
    console.error('Check subscription limits error:', error);
    return { allowed: true };
  }
};

export default {
  checkRateLimit,
  checkGlobalRateLimit,
  checkQueueRestrictions,
  checkSubscriptionLimits,
  RATE_LIMITS,
};