import { supabase } from '../config/supabase.js';
import { generateId } from '../utils/auth.js';

// Revenue split configuration (70% organization, 30% Qatalyst)
const REVENUE_SPLIT = {
  organization: 70,
  qatalyst: 30,
};

/**
 * Record a financial transaction
 */
export const recordTransaction = async ({
  userId,
  organizationId,
  ticketId,
  type,
  amount,
  currency = 'NGN',
  status = 'PENDING',
  paymentMethod,
  reference,
  description,
}) => {
  try {
    const transactionId = generateId('txn');

    const { data, error } = await supabase
      .from('transactions')
      .insert([
        {
          id: transactionId,
          user_id: userId,
          organization_id: organizationId,
          ticket_id: ticketId,
          type,
          amount,
          currency,
          status,
          payment_method: paymentMethod,
          reference,
          description,
          created_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (error) throw error;

    return { success: true, data };
  } catch (error) {
    console.error('Record transaction error:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Calculate revenue split between organization and Qatalyst
 */
export const calculateRevenueSplit = (amount, organizationId) => {
  const organizationAmount = (amount * REVENUE_SPLIT.organization) / 100;
  const qatalystAmount = (amount * REVENUE_SPLIT.qatalyst) / 100;

  return {
    total: amount,
    organizationAmount: Math.round(organizationAmount),
    qatalystAmount: Math.round(qatalystAmount),
    split: REVENUE_SPLIT,
    calculatedAt: new Date().toISOString(),
  };
};

/**
 * Get wallet for a user (create if doesn't exist)
 */
export const getOrCreateWallet = async (userId) => {
  try {
    // Try to get existing wallet
    let { data: wallet, error } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', userId)
      .single();

    // If no wallet, create one
    if (!wallet && error?.code === 'PGRST116') {
      const { data: newWallet, error: createError } = await supabase
        .from('wallets')
        .insert([
          {
            id: generateId('wal'),
            user_id: userId,
            balance: 0,
            currency: 'NGN',
            created_at: new Date().toISOString(),
          },
        ])
        .select()
        .single();

      if (createError) throw createError;
      wallet = newWallet;
    }

    return { success: true, data: wallet };
  } catch (error) {
    console.error('Get/create wallet error:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Add funds to wallet (from bank transfer or bonus)
 */
export const addToWallet = async (userId, amount, source, description) => {
  try {
    // Get current wallet
    const { data: wallet, error: walletError } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (walletError) throw walletError;

    const newBalance = wallet.balance + amount;

    // Update wallet
    const { data: updated, error: updateError } = await supabase
      .from('wallets')
      .update({
        balance: newBalance,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .select()
      .single();

    if (updateError) throw updateError;

    // Record transaction
    await recordTransaction({
      userId,
      organizationId: wallet.organization_id,
      type: 'WALLET_TOPUP',
      amount,
      currency: 'NGN',
      status: 'COMPLETED',
      paymentMethod: source,
      description: description || `Wallet top-up from ${source}`,
    });

    return { success: true, data: updated };
  } catch (error) {
    console.error('Add to wallet error:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Get transaction history for a user
 */
export const getTransactionHistory = async (userId, filters = {}) => {
  try {
    let query = supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (filters.type) {
      query = query.eq('type', filters.type);
    }
    if (filters.status) {
      query = query.eq('status', filters.status);
    }
    if (filters.limit) {
      query = query.limit(filters.limit);
    }

    const { data, error } = await query;

    if (error) throw error;

    return { success: true, data: data || [] };
  } catch (error) {
    console.error('Get transaction history error:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Get organization's revenue summary
 */
export const getOrganizationRevenue = async (organizationId, startDate, endDate) => {
  try {
    let query = supabase
      .from('transactions')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('type', 'REVENUE_SHARE')
      .eq('status', 'COMPLETED');

    if (startDate) {
      query = query.gte('created_at', startDate);
    }
    if (endDate) {
      query = query.lte('created_at', endDate);
    }

    const { data, error } = await query;

    if (error) throw error;

    const total = (data || []).reduce((sum, t) => sum + t.amount, 0);

    return {
      success: true,
      data: {
        totalRevenue: total,
        transactionCount: data?.length || 0,
        transactions: data || [],
        period: { startDate, endDate },
      },
    };
  } catch (error) {
    console.error('Get organization revenue error:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Get Qatalyst platform revenue (super admin only)
 */
export const getPlatformRevenue = async (startDate, endDate) => {
  try {
    let query = supabase
      .from('transactions')
      .select('*, organizations!inner(name)')
      .eq('type', 'REVENUE_SHARE')
      .eq('status', 'COMPLETED');

    if (startDate) {
      query = query.gte('created_at', startDate);
    }
    if (endDate) {
      query = query.lte('created_at', endDate);
    }

    const { data, error } = await query;

    if (error) throw error;

    // Group by organization
    const byOrganization = {};
    (data || []).forEach(t => {
      const orgId = t.organization_id;
      if (!byOrganization[orgId]) {
        byOrganization[orgId] = {
          organizationId: orgId,
          organizationName: t.organizations?.name,
          total: 0,
          count: 0,
        };
      }
      byOrganization[orgId].total += t.amount;
      byOrganization[orgId].count += 1;
    });

    const total = (data || []).reduce((sum, t) => sum + t.amount, 0);

    return {
      success: true,
      data: {
        totalRevenue: total,
        transactionCount: data?.length || 0,
        byOrganization: Object.values(byOrganization),
        period: { startDate, endDate },
      },
    };
  } catch (error) {
    console.error('Get platform revenue error:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Process payout to organization
 */
export const processPayout = async (organizationId, amount, bankDetails) => {
  try {
    // This would integrate with Flutterwave for bank transfers
    // For now, just record the payout request
    
    const payoutId = generateId('pout');

    const { data, error } = await supabase
      .from('payouts')
      .insert([
        {
          id: payoutId,
          organization_id: organizationId,
          amount,
          currency: 'NGN',
          status: 'PENDING',
          bank_details: bankDetails,
          created_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (error) throw error;

    return { success: true, data };
  } catch (error) {
    console.error('Process payout error:', error);
    return { success: false, error: error.message };
  }
};

export default {
  recordTransaction,
  calculateRevenueSplit,
  getOrCreateWallet,
  addToWallet,
  getTransactionHistory,
  getOrganizationRevenue,
  getPlatformRevenue,
  processPayout,
  REVENUE_SPLIT,
};