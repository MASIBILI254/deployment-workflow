import { supabase } from "../config/supabase.js";
import { generateId } from "../utils/auth.js";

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
  currency = "NGN",
  status = "PENDING",
  paymentMethod,
  reference,
  description,
  metadata,
}) => {
  try {
    const transactionId = generateId("txn");

    const { data, error } = await supabase
      .from("transactions")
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
          metadata,
          created_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (error) throw error;

    return { success: true, data };
  } catch (error) {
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

export const recordPriorityRevenueSplit = async ({
  transactionId,
  organizationId,
  userId,
  ticketId,
  amount,
  currency = "NGN",
  paymentMethod = "flutterwave",
  reference,
  priorityType,
}) => {
  try {
    const split = calculateRevenueSplit(amount);

    const orgReference = `${reference}-ORG-SHARE`;
    const qatalystReference = `${reference}-QATALYST-SHARE`;

    const { data: existingOrg, error: existingOrgError } = await supabase
      .from("transactions")
      .select("*")
      .eq("reference", orgReference)
      .maybeSingle();
    if (existingOrgError) throw existingOrgError;

    const { data: existingQatalyst, error: existingQatalystError } =
      await supabase
        .from("transactions")
        .select("*")
        .eq("reference", qatalystReference)
        .maybeSingle();
    if (existingQatalystError) throw existingQatalystError;

    if (existingOrg && existingQatalyst) {
      return {
        success: true,
        data: {
          organizationShare: existingOrg,
          qatalystShare: existingQatalyst,
          split,
        },
      };
    }

    const orgTxnId = generateId("txn");
    const { data: orgTxn, error: orgError } = await supabase
      .from("transactions")
      .insert([
        {
          id: orgTxnId,
          user_id: userId,
          organization_id: organizationId,
          ticket_id: ticketId,
          type: "REVENUE_SHARE",
          amount: split.organizationAmount,
          currency,
          status: "COMPLETED",
          payment_method: paymentMethod,
          reference: orgReference,
          description: `70% revenue share for priority purchase ${priorityType}`,
          metadata: {
            parentTransactionId: transactionId,
            priorityType,
            sharePercentage: 70,
          },
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();
    if (orgError) throw orgError;

    const qatalystTxnId = generateId("txn");
    const { data: qatalystTxn, error: qatalystError } = await supabase
      .from("transactions")
      .insert([
        {
          id: qatalystTxnId,
          type: "REVENUE_SHARE",
          amount: split.qatalystAmount,
          currency,
          status: "COMPLETED",
          payment_method: paymentMethod,
          reference: qatalystReference,
          description: `30% platform revenue share for priority purchase ${priorityType}`,
          metadata: {
            parentTransactionId: transactionId,
            priorityType,
            sharePercentage: 30,
            recipientType: "PLATFORM",
          },
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();
    if (qatalystError) throw qatalystError;

    return {
      success: true,
      data: {
        organizationShare: orgTxn,
        qatalystShare: qatalystTxn,
        split,
      },
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

/**
 * Get wallet for a user (create if doesn't exist)
 */
export const getCreditAllowanceFromPlan = (plan) => {
  const limits =
    typeof plan?.limits === "string"
      ? JSON.parse(plan.limits)
      : plan?.limits || {};
  const credits =
    limits?.credits ??
    limits?.creditAllowance ??
    limits?.credit_allowance ??
    limits?.credit_balance;
  const parsed = Number(credits);

  return Number.isFinite(parsed) ? parsed : 0;
};

export const QUEUE_PASS_TIERS = [
  { key: "free", label: "Free Pass", credits: 0, rank: 1 },
  { key: "quick", label: "Quick Pass", credits: 1, rank: 2 },
  { key: "easy", label: "Easy Pass", credits: 3, rank: 3 },
  { key: "smart", label: "Smart Pass", credits: 5, rank: 4 },
  { key: "premium", label: "Premium Pass", credits: 10, rank: 5 },
];

export const getQueuePassTier = (value) => {
  if (value === null || value === undefined) {
    return { key: "free", label: "Free Pass", credits: 0, rank: 1 };
  }

  if (typeof value === "number") {
    const match = QUEUE_PASS_TIERS.find((tier) => tier.credits === value);
    return match
      ? { key: match.key, label: match.label, credits: match.credits, rank: match.rank }
      : { key: "free", label: "Free Pass", credits: 0, rank: 1 };
  }

  const normalized = String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

  const aliasMap = {
    free: "free",
    freepass: "free",
    quick: "quick",
    quickpass: "quick",
    easy: "easy",
    easypass: "easy",
    smart: "smart",
    smartpass: "smart",
    premium: "premium",
    premiumpass: "premium",
    normal: "free",
    regular: "free",
    standard: "free",
    vip: "smart",
    vvip: "premium",
  };

  const key = aliasMap[normalized] || normalized;
  const match = QUEUE_PASS_TIERS.find((tier) => tier.key === key);

  if (match) {
    return {
      key: match.key,
      label: match.label,
      credits: match.credits,
      rank: match.rank,
    };
  }

  const passMatch = QUEUE_PASS_TIERS.find(
    (tier) =>
      String(tier.label).toLowerCase().replace(/[^a-z0-9]+/g, "") === normalized,
  );

  return passMatch
    ? {
        key: passMatch.key,
        label: passMatch.label,
        credits: passMatch.credits,
        rank: passMatch.rank,
      }
    : { key: "free", label: "Free Pass", credits: 0, rank: 1 };
};

export const getQueuePriorityRank = (value) => {
  return getQueuePassTier(value).rank;
};

export const canBookQueuePass = (pass, channel) => {
  const channelName = String(channel || "").trim().toLowerCase();
  const tier = getQueuePassTier(pass?.name || pass?.label || pass?.key || pass);

  if (tier.key === "free" && channelName !== "kiosk") {
    return false;
  }

  return true;
};

export const getTicketCreditCost = (service) => {
  if (service && Number.isFinite(Number(service.price))) {
    return Number(service.price);
  }

  if (service && service.priority) {
    const tier = getQueuePassTier(service.priority);
    return tier.credits;
  }

  if (service && service.ticketType) {
    const tier = getQueuePassTier(service.ticketType);
    return tier.credits;
  }

  return 100;
};

export const getCreditBalance = async (userId) => {
  try {
    const creditAccountResult = await getOrCreateCreditAccount(userId);

    if (!creditAccountResult.success) {
      return { success: false, error: creditAccountResult.error };
    }

    const wallet = creditAccountResult.data;

    return {
      success: true,
      data: {
        credits: Number(wallet.balance || 0),
        balance: Number(wallet.balance || 0),
        currency: wallet.currency,
      },
    };
  } catch (error) {
    console.error("Get credit balance error:", error);
    return { success: false, error: error.message };
  }
};

export const getCreditHistory = async (userId, filters = {}) => {
  try {
    const creditTypes = [
      "TICKET_CREDIT_DEBIT",
      "SUBSCRIPTION_CREDIT",
      "CREDIT_PURCHASE",
      "CREDIT_GRANT",
    ];

    let query = supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .in("type", creditTypes)
      .order("created_at", { ascending: false });

    if (filters.type) {
      query = query.eq("type", filters.type);
    }
    if (filters.status) {
      query = query.eq("status", filters.status);
    }
    if (filters.limit) {
      query = query.limit(filters.limit);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    return { success: true, data: data || [] };
  } catch (error) {
    console.error("Get credit history error:", error);
    return { success: false, error: error.message };
  }
};

export const debitCredits = async (userId, amount) => {
  try {
    const creditAccountResult = await getOrCreateCreditAccount(userId);

    if (!creditAccountResult.success) {
      return {
        success: false,
        error: creditAccountResult.error,
      };
    }

    const wallet = creditAccountResult.data;
    const currentBalance = Number(wallet.balance || 0);

    if (currentBalance < amount) {
      return {
        success: false,
        error: "Insufficient credits",
        balance: currentBalance,
        required: amount,
        insufficient: true,
      };
    }

    const newBalance = currentBalance - amount;

    const { data: updated, error: updateError } = await supabase
      .from("wallets")
      .update({
        balance: newBalance,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .select()
      .single();

    if (updateError) throw updateError;

    return {
      success: true,
      data: updated,
      balance: newBalance,
      previousBalance: currentBalance,
    };
  } catch (error) {
    console.error("Debit credits error:", error);

    return {
      success: false,
      error: error.message,
    };
  }
};

export const grantCredits = async (
  userId,
  amount,
  source,
  description,
  metadata = {},
  type = "SUBSCRIPTION_CREDIT",
) => {
  try {
    const creditAccountResult = await getOrCreateCreditAccount(userId);

    if (!creditAccountResult.success) {
      return { success: false, error: creditAccountResult.error };
    }

    const wallet = creditAccountResult.data;
    const newBalance = Number(wallet.balance || 0) + Number(amount || 0);

    if ((metadata.paymentId || metadata.txRef) && type === "CREDIT_PURCHASE") {
      const existingQuery = supabase
        .from("transactions")
        .select("id")
        .eq("user_id", userId)
        .eq("type", type);

      if (metadata.paymentId) {
        existingQuery.eq("metadata->>paymentId", metadata.paymentId);
      }
      if (metadata.txRef) {
        existingQuery.eq("metadata->>txRef", metadata.txRef);
      }

      const { data: existingTransaction, error: existingError } =
        await existingQuery.maybeSingle();
      if (existingError) throw existingError;

      if (existingTransaction) {
        return {
          success: true,
          data: wallet,
          balance: Number(wallet.balance || 0),
        };
      }
    }

    const { data: updated, error: updateError } = await supabase
      .from("wallets")
      .update({
        balance: newBalance,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .select()
      .single();

    if (updateError) throw updateError;

    await recordTransaction({
      userId,
      organizationId: wallet.organization_id,
      type,
      amount: Number(amount || 0),
      currency: "NGN",
      status: "COMPLETED",
      paymentMethod: source,
      description: description || "Credits granted via subscription",
      metadata: {
        ...metadata,
        source,
      },
    });

    return { success: true, data: updated, balance: newBalance };
  } catch (error) {
    console.error("Grant credits error:", error);
    return { success: false, error: error.message };
  }
};

export const getOrCreateCreditAccount = async (userId) => {
  try {
    // Try to get existing credit account
    let { data: creditAccount, error } = await supabase
      .from("wallets")
      .select("*")
      .eq("user_id", userId)
      .single();

    // If no account exists, create one
    if (!creditAccount && error?.code === "PGRST116") {
      const { data: newCreditAccount, error: createError } = await supabase
        .from("wallets")
        .insert([
          {
            id: generateId("wal"),
            user_id: userId,
            balance: 0,
            currency: "NGN",
            created_at: new Date().toISOString(),
          },
        ])
        .select()
        .single();

      if (createError) throw createError;
      creditAccount = newCreditAccount;
    }

    return { success: true, data: creditAccount };
  } catch (error) {
    console.error("Get/create credit account error:", error);
    return { success: false, error: error.message };
  }
};

/**
 * Get transaction history for a user
 */
export const getTransactionHistory = async (userId, filters = {}) => {
  try {
    let query = supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (filters.type) {
      query = query.eq("type", filters.type);
    }
    if (filters.status) {
      query = query.eq("status", filters.status);
    }
    if (filters.limit) {
      query = query.limit(filters.limit);
    }

    const { data, error } = await query;

    if (error) throw error;

    return { success: true, data: data || [] };
  } catch (error) {
    console.error("Get transaction history error:", error);
    return { success: false, error: error.message };
  }
};

/**
 * Get organization's revenue summary
 */
export const getOrganizationRevenue = async (
  organizationId,
  startDate,
  endDate,
) => {
  try {
    let query = supabase
      .from("transactions")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("type", "REVENUE_SHARE")
      .eq("status", "COMPLETED");

    if (startDate) {
      query = query.gte("created_at", startDate);
    }
    if (endDate) {
      query = query.lte("created_at", endDate);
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
    console.error("Get organization revenue error:", error);
    return { success: false, error: error.message };
  }
};

/**
 * Get Qatalyst platform revenue (super admin only)
 */
export const getPlatformRevenue = async (startDate, endDate) => {
  try {
    let query = supabase
      .from("transactions")
      .select("*, organizations!inner(name)")
      .eq("type", "REVENUE_SHARE")
      .eq("status", "COMPLETED");

    if (startDate) {
      query = query.gte("created_at", startDate);
    }
    if (endDate) {
      query = query.lte("created_at", endDate);
    }

    const { data, error } = await query;

    if (error) throw error;

    // Group by organization
    const byOrganization = {};
    (data || []).forEach((t) => {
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
    console.error("Get platform revenue error:", error);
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

    const payoutId = generateId("pout");

    const { data, error } = await supabase
      .from("payouts")
      .insert([
        {
          id: payoutId,
          organization_id: organizationId,
          amount,
          currency: "NGN",
          status: "PENDING",
          bank_details: bankDetails,
          created_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (error) throw error;

    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

/**
 * Calculate service payment split (60% organization, 40% Qatalyst)
 * Used specifically for service payments
 */
export const calculateServicePaymentSplit = (amount) => {
  const organizationAmount = (amount * 60) / 100;
  const qatalystAmount = (amount * 40) / 100;

  return {
    total: amount,
    organizationAmount: Math.round(organizationAmount * 100) / 100,
    qatalystAmount: Math.round(qatalystAmount * 100) / 100,
    split: {
      organization: 60,
      qatalyst: 40,
    },
    calculatedAt: new Date().toISOString(),
  };
};

/**
 * Record service payment and split revenue
 * Creates two transactions: one for organization share, one for Qatalyst share
 */
export const recordServicePayment = async ({
  userId,
  organizationId,
  serviceId,
  serviceName,
  amount,
  currency = "NGN",
  paymentMethod = "flutterwave",
  reference,
  customerName,
  customerEmail,
}) => {
  try {
    // Calculate the split
    const split = calculateServicePaymentSplit(amount);

    // Avoid duplicate service payment recording
    const { data: existingMaster, error: existingError } = await supabase
      .from("transactions")
      .select("*")
      .eq("reference", reference)
      .eq("type", "SERVICE_PAYMENT")
      .maybeSingle();

    if (existingError) throw existingError;

    if (existingMaster) {
      const { data: existingOrgShare, error: existingOrgError } = await supabase
        .from("transactions")
        .select("*")
        .eq("reference", `${reference}-ORG-SHARE`)
        .maybeSingle();

      if (existingOrgError) throw existingOrgError;

      const { data: existingQatalystShare, error: existingQatalystError } =
        await supabase
          .from("transactions")
          .select("*")
          .eq("reference", `${reference}-QATALYST-SHARE`)
          .maybeSingle();

      if (existingQatalystError) throw existingQatalystError;

      return {
        success: true,
        data: {
          masterTransaction: existingMaster,
          organizationShare: existingOrgShare,
          qatalystShare: existingQatalystShare,
          split: {
            total: split.total,
            organizationAmount: split.organizationAmount,
            qatalystAmount: split.qatalystAmount,
          },
        },
      };
    }

    // Create master transaction for the full payment
    const masterTxnId = generateId("txn");
    const { data: masterTxn, error: masterError } = await supabase
      .from("transactions")
      .insert([
        {
          id: masterTxnId,
          user_id: userId,
          organization_id: organizationId,
          type: "SERVICE_PAYMENT",
          amount: amount,
          currency,
          status: "COMPLETED",
          payment_method: paymentMethod,
          reference,
          description: `Service payment for: ${serviceName}`,
          metadata: {
            serviceId,
            serviceName,
            customerName,
            customerEmail,
            splitAmount: {
              organization: split.organizationAmount,
              qatalyst: split.qatalystAmount,
            },
          },
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (masterError) throw masterError;

    // Create revenue share transaction for organization
    const orgRevenueTxnId = generateId("txn");
    const { data: orgTxn, error: orgError } = await supabase
      .from("transactions")
      .insert([
        {
          id: orgRevenueTxnId,
          organization_id: organizationId,
          type: "REVENUE_SHARE",
          amount: split.organizationAmount,
          currency,
          status: "COMPLETED",
          payment_method: paymentMethod,
          reference: `${reference}-ORG-SHARE`,
          description: `60% Revenue share from service: ${serviceName}`,
          metadata: {
            serviceId,
            serviceName,
            parentTransactionId: masterTxnId,
            sharePercentage: 60,
          },
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (orgError) throw orgError;

    // Create revenue share transaction for Qatalyst (using system user/org id)
    const qatalystTxnId = generateId("txn");
    const { data: qatalystTxn, error: qatalystError } = await supabase
      .from("transactions")
      .insert([
        {
          id: qatalystTxnId,
          type: "REVENUE_SHARE",
          amount: split.qatalystAmount,
          currency,
          status: "COMPLETED",
          payment_method: paymentMethod,
          reference: `${reference}-QATALYST-SHARE`,
          description: `40% Revenue share (Qatalyst platform) from service: ${serviceName}`,
          metadata: {
            serviceId,
            serviceName,
            parentTransactionId: masterTxnId,
            sharePercentage: 40,
            recipientType: "PLATFORM",
          },
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (qatalystError) throw qatalystError;

    return {
      success: true,
      data: {
        masterTransaction: masterTxn,
        organizationShare: orgTxn,
        qatalystShare: qatalystTxn,
        split: {
          total: split.total,
          organizationAmount: split.organizationAmount,
          qatalystAmount: split.qatalystAmount,
        },
      },
    };
  } catch (error) {
    console.error("Record service payment error:", error);
    return { success: false, error: error.message };
  }
};

/**
 * Get service payment history for organization
 */
export const getServicePaymentHistory = async (
  organizationId,
  filters = {},
) => {
  try {
    let query = supabase
      .from("transactions")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("type", "SERVICE_PAYMENT")
      .order("created_at", { ascending: false });

    if (filters.status) {
      query = query.eq("status", filters.status);
    }
    if (filters.limit) {
      query = query.limit(filters.limit);
    }
    if (filters.startDate) {
      query = query.gte("created_at", filters.startDate);
    }
    if (filters.endDate) {
      query = query.lte("created_at", filters.endDate);
    }

    const { data, error } = await query;

    if (error) throw error;

    const total = (data || []).reduce((sum, t) => sum + t.amount, 0);

    return {
      success: true,
      data: {
        total,
        count: data?.length || 0,
        payments: data || [],
      },
    };
  } catch (error) {
    console.error("Get service payment history error:", error);
    return { success: false, error: error.message };
  }
};

//Get QueuePass catalogue (customer-facing products)
export const getQueuePassCatalogue = async (organizationId = null) => {
  try {
    let query = supabase
      .from("queue_passes")
      .select("*")
      .eq("is_active", true)
      .order("display_order", { ascending: true });

    // If org provided, include org-specific passes + global defaults
    if (organizationId) {
      const { data, error } = await query;
      if (error) throw error;

      // Filter to include org-specific (organization_id matches) or global (organization_id is null)
      const passes = (data || []).filter(
        (p) =>
          p.organization_id === organizationId || p.organization_id === null,
      );

      return { success: true, data: passes };
    } else {
      // Return only global passes (organization_id is null)
      query = query.is("organization_id", null);
      const { data, error } = await query;
      if (error) throw error;
      return { success: true, data: data || [] };
    }
  } catch (error) {
    console.error("Get queue pass catalogue error:", error);
    return { success: false, error: error.message };
  }
};

/**
 * Get service credit cost based on organization configuration
 * Falls back to hardcoded defaults if no config exists
 */
export const getServiceCreditCost = async (
  organizationId,
  serviceType = "standard",
) => {
  try {
    // Normalize service type
    const normalizedType = String(serviceType || "standard")
      .trim()
      .toLowerCase();

    // Try to get org-specific config
    const { data, error } = await supabase
      .from("service_credit_config")
      .select("credit_cost")
      .eq("organization_id", organizationId)
      .eq("service_type", normalizedType)
      .eq("is_active", true)
      .maybeSingle();

    if (error && error.code !== "PGRST116") {
      throw error;
    }

    // If found, return the configured cost
    if (data) {
      return { success: true, data: { creditCost: Number(data.credit_cost) } };
    }

    // Fallback to hardcoded defaults
    const defaultCreditMap = {
      free: 0,
      standard: 1,
      regular: 1,
      normal: 1,
      quick: 1,
      easy: 3,
      smart: 5,
      premium: 10,
      vip: 5,
      vvip: 10,
    };

    const creditCost = defaultCreditMap[normalizedType] || 1;

    return {
      success: true,
      data: { creditCost, isDefault: true },
    };
  } catch (error) {
    console.error("Get service credit cost error:", error);
    return { success: false, error: error.message };
  }
};

/**
 * Process QueuePass purchase
 * Records purchase and grants credits to user
 */
export const processQueuePassPurchase = async ({
  userId,
  passId,
  flutterWaveReference,
  amountPaid,
  organizationId = null,
}) => {
  try {
    // 1. Get QueuePass
    const { data: pass, error: passError } = await supabase
      .from("queue_passes")
      .select("*")
      .eq("id", passId)
      .single();

    if (passError || !pass) {
      return {
        success: false,
        error: "Queue pass not found",
      };
    }

    // 2. Validate amount
    if (Number(amountPaid) < Number(pass.price)) {
      return {
        success: false,
        error: "Amount paid is less than QueuePass price",
      };
    }

    // 3. Create purchase record
    const purchaseId = generateId("qpp");

    const { data: purchase, error: purchaseError } = await supabase
      .from("queue_pass_purchases")
      .insert([
        {
          id: purchaseId,
          user_id: userId,
          pass_id: passId,
          organization_id: organizationId || pass.organization_id,
          flutterwave_reference: flutterWaveReference,
          amount_paid: amountPaid,
          credits_granted: pass.credits_granted,
          bonus_credits: pass.bonus_credits,
          total_credits: pass.credits_granted + pass.bonus_credits,
          status: "completed",
          completed_at: new Date().toISOString(),
        },
      ])
      .select()
      .single();

    if (purchaseError) throw purchaseError;

    // 4. Grant credits to user
    const totalCredits = pass.credits_granted + pass.bonus_credits;

    const creditResult = await grantCredits(
      userId,
      totalCredits,
      "queue_pass_purchase",
      `Purchased ${pass.name}`,
      {
        passId,
        passName: pass.name,
        purchaseId,
        baseCredits: pass.credits_granted,
        bonusCredits: pass.bonus_credits,
        flutterWaveReference,
      },
      "QUEUE_PASS_CREDIT",
    );

    if (!creditResult.success) {
      await supabase.from("queue_pass_purchases").delete().eq("id", purchaseId);
      return { success: false, error: "Failed to grant credits" };
    }

    // 5. Record revenue split transaction (70% org, 30% platform)
    const split = calculateRevenueSplit(amountPaid);

    const orgTxnId = generateId("txn");
    await supabase.from("transactions").insert([
      {
        id: orgTxnId,
        user_id: userId,
        organization_id: organizationId || pass.organization_id,
        type: "QUEUE_PASS_REVENUE_SHARE",
        amount: split.organizationAmount,
        currency: "NGN",
        status: "COMPLETED",
        payment_method: "flutterwave",
        reference: `${flutterWaveReference}-ORG-SHARE`,
        description: `70% revenue share for ${pass.name}`,
        metadata: {
          purchaseId,
          passId,
          sharePercentage: 70,
        },
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
      },
    ]);

    const platformTxnId = generateId("txn");
    await supabase.from("transactions").insert([
      {
        id: platformTxnId,
        user_id: userId,
        type: "QUEUE_PASS_REVENUE_SHARE",
        amount: split.qatalystAmount,
        currency: "NGN",
        status: "COMPLETED",
        payment_method: "flutterwave",
        reference: `${flutterWaveReference}-PLATFORM-SHARE`,
        description: `30% platform revenue share for ${pass.name}`,
        metadata: {
          purchaseId,
          passId,
          sharePercentage: 30,
          recipientType: "PLATFORM",
        },
        created_at: new Date().toISOString(),
        completed_at: new Date().toISOString(),
      },
    ]);

    return {
      success: true,
      data: {
        purchase,
        creditsGranted: totalCredits,
        revenueSplit: split,
      },
    };
  } catch (error) {
    console.error("Process queue pass purchase error:", error);
    return { success: false, error: error.message };
  }
};

/**
 * Get user's QueuePass purchase history
 */
export const getQueuePassPurchaseHistory = async (userId, filters = {}) => {
  try {
    let query = supabase
      .from("queue_pass_purchases")
      .select(
        `
        *,
        queue_passes (
          id,
          name,
          description,
          price,
          currency
        )
      `,
      )
      .eq("user_id", userId)
      .order("purchased_at", { ascending: false });

    if (filters.status) {
      query = query.eq("status", filters.status);
    }
    if (filters.limit) {
      query = query.limit(filters.limit);
    }

    const { data, error } = await query;

    if (error) throw error;

    return {
      success: true,
      data: {
        purchases: data || [],
        count: data?.length || 0,
      },
    };
  } catch (error) {
    console.error("Get queue pass purchase history error:", error);
    return { success: false, error: error.message };
  }
};

export default {
  recordTransaction,
  calculateRevenueSplit,
  getOrCreateCreditAccount,
  getCreditAllowanceFromPlan,
  getTicketCreditCost,
  getCreditBalance,
  getCreditHistory,
  debitCredits,
  grantCredits,
  getTransactionHistory,
  getOrganizationRevenue,
  getPlatformRevenue,
  processPayout,
  calculateServicePaymentSplit,
  recordServicePayment,
  getServicePaymentHistory,
  // QueuePass functions
  getQueuePassCatalogue,
  getServiceCreditCost,
  processQueuePassPurchase,
  getQueuePassPurchaseHistory,
  REVENUE_SPLIT,
};
