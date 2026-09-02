import express from "express";
import { supabase } from "../config/supabase.js";
import { authenticateToken, authorize } from "../middleware/auth.js";
import { generateId } from "../utils/auth.js";
import {
  initializePayment,
  verifyPaymentByRef,
  updatePaymentStatus,
  getPaymentHistory,
  getPaymentByRef,
  handleWebhook,
} from "../services/paymentService.js";
import {
  getRawBodyString,
  parseWebhookPayload,
  validateFlutterwaveSignature,
} from "../services/flutterwaveWebhookUtils.js";
import {
  getCreditAllowanceFromPlan,
  grantCredits,
  processQueuePassPurchase,
} from "../services/financialService.js";

const router = express.Router();  

// Get all subscription plans (public endpoint)
router.get("/plans", async (req, res) => {
  try {
    const { data: plans, error } = await supabase
      .from("subscription_plans")
      .select("*")
      .eq("is_active", true)
      .order("display_order", { ascending: true });

    if (error) throw error;

    // Transform the data to match the expected format
    const transformedPlans = plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      currency: plan.currency,
      period: plan.period,
      description: plan.description,
      features:
        typeof plan.features === "string"
          ? JSON.parse(plan.features)
          : plan.features,
      recommended: plan.recommended,
      pricing:
        typeof plan.pricing === "string"
          ? JSON.parse(plan.pricing)
          : plan.pricing,
      limits:
        typeof plan.limits === "string" ? JSON.parse(plan.limits) : plan.limits,
      featureFlags:
        typeof plan.feature_flags === "string"
          ? JSON.parse(plan.feature_flags)
          : plan.feature_flags,
    }));

    res.json(transformedPlans);
  } catch (error) {
    console.error("Error fetching subscription plans:", error);
    res.status(500).json({ error: "Failed to fetch subscription plans" });
  }
});
//create subscription plan (Super Admin only)
router.post(
  "/plans",
  authenticateToken,
  authorize("org_admin"),
  async (req, res) => {
    const {
      name,
      currency,
      period,
      description,
      features,
      recommended,
      pricing,
      limits,
      featureFlags,
    } = req.body;
    if (
      !name ||
      !currency ||
      !period ||
      !description ||
      !features ||
      !pricing ||
      !limits
    ) {
      return res.status(400).json({ error: "Missing required fields" });
    }
    const planId = generateId("plan");
    try {
      const { data: newPlan, error } = await supabase
        .from("subscription_plans")
        .insert([
          {
            id: planId,
            name: name,
            currency: currency,
            period: period,
            description: description,
            features: Array.isArray(features)
              ? JSON.stringify(features)
              : features,
            recommended: recommended,
            pricing: Array.isArray(pricing) ? JSON.stringify(pricing) : pricing,
            limits: Array.isArray(limits) ? JSON.stringify(limits) : limits,
            feature_flags: Array.isArray(featureFlags)
              ? JSON.stringify(featureFlags)
              : featureFlags,
            is_active: true,
          },
        ])
        .select()
        .single();

      if (error) {
        return res
          .status(500)
          .json({ error: "Failed to create subscription plan" });
      }
      res.status(201).json(newPlan);
    } catch (error) {
      res.status(500).json({ error: "Failed to create subscription plan" });
    }
  },
);

// create organization subscription
router.post(
  "/subscribe",
  authenticateToken,
  authorize("org_admin", "staff"),
  async (req, res) => {
    const { planId } = req.body;

    if (!planId) {
      return res.status(400).json({ error: "Plan ID is required" });
    }
    const orgId = req.user.organizationId;

    if (req.user.organizationId !== orgId) {
      return res.status(403).json({ error: "Unauthorized" });
    }
    const subId = generateId("sub");
    try {
      // Check if the plan exists and is active
      const { data: plan, error: planError } = await supabase
        .from("subscription_plans")
        .select("*")
        .eq("id", planId)
        .eq("is_active", true)
        .single();

      if (planError) {
        return res
          .status(500)
          .json({ error: "Failed to fetch subscription plan" });
      }

      if (!plan) {
        return res.status(404).json({ error: "Plan not found or inactive" });
      }
      //check if planId and orgId already exists in organization_subscriptions
      const { data: existingSub, error: existingSubError } = await supabase
        .from("organization_subscriptions")
        .select("*")
        .eq("plan_id", planId)
        .eq("organization_id", orgId)
        .eq("status", "active")
        .maybeSingle();
      if (existingSubError && existingSubError.code !== "PGRST116") {
        return res
          .status(500)
          .json({ error: "Failed to check existing subscription" });
      }
      if (existingSub) {
        return res
          .status(400)
          .json({ error: "Organization already subscribed to this plan" });
      }

      // Create the organization subscription
      const { data: subscription, error: subscriptionError } = await supabase
        .from("organization_subscriptions")
        .insert([
          {
            id: subId,
            organization_id: orgId,
            plan_id: planId,
            status: "active",
            start_date: new Date(),
            end_date: new Date(new Date().setMonth(new Date().getMonth() + 12)), // 1 year subscription
            auto_renew: true,
          },
        ])
        .select()
        .single();

      if (subscriptionError) {
        return res
          .status(500)
          .json({ error: "Failed to create organization subscription" });
      }

      const creditsToGrant = getCreditAllowanceFromPlan(plan);
      let grantedCredits = 0;

      if (creditsToGrant > 0) {
        const creditResult = await grantCredits(
          req.user.id,
          creditsToGrant,
          "SUBSCRIPTION",
          `Credits granted from ${plan.name} subscription`,
          {
            subscriptionId: subId,
            planId: plan.id,
          },
        );

        if (creditResult.success) {
          grantedCredits = creditsToGrant;
        }
      }

      res.status(201).json({
        ...subscription,
        creditsGranted: grantedCredits,
        creditsBalance: grantedCredits > 0 ? grantedCredits : undefined,
      });
    } catch (error) {
      res
        .status(500)
        .json({ error: "Failed to create organization subscription" });
    }
  },
);

// Get billing info for the organization
router.get(
  "/info/:orgId",
  authenticateToken,
  authorize("org_admin", "staff"),
  async (req, res) => {
    const orgId = req.params.orgId;

    if (req.user.organizationId !== orgId) {
      return res.status(403).json({ error: "Unauthorized" });
    }

    const { data: billingInfo, error } = await supabase
      .from("organization_subscriptions")
      .select(
        `status, start_date, end_date, auto_renew,
      subscription_plans (id, name, description,features, limits, pricing, feature_flags),
      organizations (id, name)
      `,
      )
      .eq("organization_id", orgId)
      .eq("status", "active")
      .maybeSingle();

    if (error) {
      console.error("Error fetching billing info:", error);
      return res.status(500).json({ error: "Failed to fetch billing info" });
    }
    if (!billingInfo) {
      return res.status(404).json({ message: "No billing info found" });
    }

    res.json(billingInfo);
  },
);

// Initialize payment for subscription
router.post(
  "/initiate-payment",
  authenticateToken,
  authorize("org_admin", "staff"),
  async (req, res) => {
    const { planId } = req.body;

    if (!planId) {
      return res.status(400).json({ error: "Plan ID is required" });
    }

    const orgId = req.user.organizationId;

    try {
      // Get organization details
      const { data: organization, error: orgError } = await supabase
        .from("organizations")
        .select("*")
        .eq("id", orgId)
        .single();

      if (orgError || !organization) {
        return res.status(404).json({ error: "Organization not found" });
      }

      // Get plan details
      const { data: plan, error: planError } = await supabase
        .from("subscription_plans")
        .select("*")
        .eq("id", planId)
        .eq("is_active", true)
        .single();

      if (planError || !plan) {
        return res.status(404).json({ error: "Plan not found or inactive" });
      }

      // Get staff details for customer info
      const { data: staff, error: userError } = await supabase
        .from("users")
        .select("*")
        .eq("id", req.user.id)
        .single();

      if (userError || !staff) {
        return res.status(404).json({ error: "User not found" });
      }
      // Parse pricing FIRST
      const pricing =
        typeof plan.pricing === "string"
          ? JSON.parse(plan.pricing)
          : plan.pricing;

      // Extract amount safely
      let amount = 0;

      if (Array.isArray(pricing)) {
        const monthlyPlan = pricing.find((p) => p.billing_cycle === "monthly");
        const yearlyPlan = pricing.find((p) => p.billing_cycle === "yearly");

        amount = monthlyPlan?.amount || yearlyPlan?.amount || 0;
      } else {
        amount = pricing.monthly || pricing.yearly || 0;
      }

      // Validate amount
      if (amount <= 0) {
        return res.status(400).json({ error: "Invalid plan pricing" });
      }

      // Initialize Flutterwave payment
      const paymentResult = await initializePayment({
        amount,
        currency: plan.currency || "USD",
        email: staff.email,
        name: staff.name,
        phone: staff.phone || "",
        organizationId: orgId,
        organizationName: organization.name,
        planId,
        planName: plan.name,
        description: `Subscription payment for ${plan.name} plan`,
        callbackUrl: `${process.env.FRONTEND_URL || "http://localhost:5173"}/billing/payment-callback`,
        paymentType: "subscription",
        metadata: {
          userId: req.user.id,
          planId,
        },
      });

      if (!paymentResult.success) {
        return res.status(500).json({ error: paymentResult.error });
      }

      res.json({
        success: true,
        paymentLink: paymentResult.data.link,
        txRef: paymentResult.data.txRef,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to initiate payment" });
    }
  },
);

// Verify payment callback
router.post("/verify-payment", authenticateToken, async (req, res) => {
  const { txRef } = req.body;

  if (!txRef) {
    return res.status(400).json({
      error: "Transaction reference is required",
    });
  }

  try {
    // Verify payment with Flutterwave
    const verificationResult = await verifyPaymentByRef(txRef);

    if (!verificationResult.success) {
      return res.status(400).json({
        error: verificationResult.error,
      });
    }

    const transaction = verificationResult.data;

    if (transaction.status !== "successful") {
      await updatePaymentStatus(txRef, "failed");

      return res.status(400).json({
        error: "Payment not successful",
        status: transaction.status,
      });
    }

    // Update payment record
    await updatePaymentStatus(txRef, "successful", transaction.flwRef);

    // Get payment record
    const paymentRecord = await getPaymentByRef(txRef);
    console.log("Payment record:", paymentRecord);
    if (!paymentRecord.success || !paymentRecord.data) {
      return res.status(404).json({
        error: "Payment record not found",
      });
    }

    const paymentData = paymentRecord.data;

    switch (paymentData.payment_type) {
      /**
       * ==================================================
       * SUBSCRIPTION PAYMENT
       * ==================================================
       */
      case "subscription": {
        const orgId = req.user.organizationId;
        const planId = paymentData.plan_id;

        const { data: existingSub } = await supabase
          .from("organization_subscriptions")
          .select("*")
          .eq("organization_id", orgId)
          .maybeSingle();

        if (existingSub) {
          await supabase
            .from("organization_subscriptions")
            .update({
              plan_id: planId,
              status: "active",
              start_date: new Date(),
              end_date: new Date(
                new Date().setMonth(new Date().getMonth() + 12),
              ),
              auto_renew: true,
              updated_at: new Date(),
            })
            .eq("organization_id", orgId);
        } else {
          await supabase.from("organization_subscriptions").insert([
            {
              id: generateId("sub"),
              organization_id: orgId,
              plan_id: planId,
              status: "active",
              start_date: new Date(),
              end_date: new Date(
                new Date().setMonth(new Date().getMonth() + 12),
              ),
              auto_renew: true,
            },
          ]);
        }

        let creditsGranted = 0;

        const { data: planDetails, error: planError } = await supabase
          .from("subscription_plans")
          .select("*")
          .eq("id", planId)
          .single();

        if (!planError && planDetails) {
          const creditsToGrant = getCreditAllowanceFromPlan(planDetails);

          if (creditsToGrant > 0) {
            const grantResult = await grantCredits(
              req.user.id,
              creditsToGrant,
              "SUBSCRIPTION",
              `Credits granted from ${planDetails.name} subscription`,
              {
                paymentId: paymentData.id,
                txRef,
                planId,
              },
            );

            if (grantResult.success) {
              creditsGranted = creditsToGrant;
            }
          }
        }

        return res.json({
          success: true,
          message: "Payment verified and subscription activated",
          creditsGranted,
          transaction,
        });
      }

      /**
       * ==================================================
       * QUEUE PASS PURCHASE
       * ==================================================
       */
      case "queuepass_purchase": {

  const purchaseResult = await processQueuePassPurchase({
    userId: req.user.id,
    passId: paymentData.pass_id,
    flutterWaveReference: transaction.flwRef,
    amountPaid: transaction.amount,
    organizationId: paymentData.organization_id,
  });

  if (!purchaseResult.success) {
    return res.status(500).json({
      error: purchaseResult.error,
    });
  }

  return res.json({
    success: true,
    message: "QueuePass purchased successfully",
    data: purchaseResult.data,
    transaction,
  });
}

      /**
       * ==================================================
       * UNKNOWN PAYMENT TYPE
       * ==================================================
       */
      default:
        return res.status(400).json({
          error: `Unsupported payment type: ${paymentData.payment_type}`,
        });
    }
  } catch (error) {
    console.error("Error verifying payment:", error);

    return res.status(500).json({
      error: "Failed to verify payment",
    });
  }
});

// Flutterwave webhook endpoint
router.post("/webhook", express.raw({ type: "*/*" }), async (req, res) => {
  try {
    const signature = req.headers["verif-hash"];
    const rawBody = getRawBodyString(req.body);

    if (!validateFlutterwaveSignature(rawBody, signature)) {
      return res.status(401).json({ error: "Invalid signature" });
    }

    const payload = parseWebhookPayload(req.body);
    if (!payload) {
      return res.status(400).json({ error: "Invalid webhook payload" });
    }

    const { event, data } = payload;
    let payloadData = data;

    if (event === "payment.completed" && data?.tx_ref) {
      const verificationResult = await verifyPaymentByRef(data.tx_ref);
      if (!verificationResult.success) {
        console.error(
          "Billing webhook verification failed:",
          verificationResult.error,
        );
        return res
          .status(400)
          .json({ error: "Transaction verification failed" });
      }

      if (verificationResult.data.status !== "successful") {
        console.error(
          "Billing webhook transaction not successful:",
          verificationResult.data.status,
        );
        return res.status(400).json({ error: "Transaction not successful" });
      }

      payloadData = verificationResult.data;
    }

    // Handle the webhook
    const result = await handleWebhook(event, payloadData);

    if (result.success) {
      res.json({ success: true });
    } else {
      res.status(500).json({ error: "Webhook processing failed" });
    }
  } catch (error) {
    console.error("Billing webhook error:", error);
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

// Cancel subscription
router.post(
  "/cancel-subscription",
  authenticateToken,
  authorize("org_admin"),
  async (req, res) => {
    const orgId = req.user.organizationId;

    try {
      const { data: subscription, error } = await supabase
        .from("organization_subscriptions")
        .select("*")
        .eq("organization_id", orgId)
        .eq("status", "active")
        .maybeSingle();

      if (error) {
        console.error("Error fetching subscription:", error);
        return res.status(500).json({ error: "Failed to fetch subscription" });
      }

      if (!subscription) {
        return res.status(404).json({ error: "No active subscription found" });
      }

      // Update subscription to cancel
      const { data: updatedSub, error: updateError } = await supabase
        .from("organization_subscriptions")
        .update({
          auto_renew: false,
          status: "cancelled",
          updated_at: new Date(),
        })
        .eq("organization_id", orgId)
        .select()
        .single();

      if (updateError) {
        return res.status(500).json({ error: "Failed to cancel subscription" });
      }

      res.json({
        success: true,
        message: "Subscription cancelled successfully",
        subscription: updatedSub,
      });
    } catch (error) {
      console.error("Error cancelling subscription:", error);
      res.status(500).json({ error: "Failed to cancel subscription" });
    }
  },
);

// Check payment status
router.get(
  "/payment-status/:txRef",
  authenticateToken,
  authorize("org_admin"),
  async (req, res) => {
    const { txRef } = req.params;

    try {
      const orgId = req.user.organizationId;
      if (orgId !== req.user.organizationId) {
        return res.status(403).json({ error: "Unauthorized" });
      }
      const result = await getPaymentByRef(txRef);

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }

      if (!result.data) {
        return res.status(404).json({ error: "Payment not found" });
      }

      res.json({
        success: true,
        payment: result.data,
      });
    } catch (error) {
      console.error("Error fetching payment status:", error);
      res.status(500).json({ error: "Failed to fetch payment status" });
    }
  },
);
// get oragnization paymnets
router.get(
  "/organization-payments",
  authenticateToken,
  authorize("org_admin", "staff"),
  async (req, res) => {
    const orgId = req.user.organizationId;

    if (!orgId) {
      return res.status(403).json({ error: "Unauthorized" });
    }
    try {
      const { data: payments, error } = await supabase
        .from("payments")
        .select(
          `
        *,
        organizations (
          organization_subscriptions (id, status, end_date)
        )
      `,
        )
        .eq("organization_id", orgId);
      if (error) {
        return res
          .status(500)
          .json({ error: "Failed to fetch organization payments" });
      }
      const activeSubs = (payments || []).map((p) => ({
        ...p,
        subscriptions: (
          p.organizations?.organization_subscriptions || []
        ).filter((sub) => !sub.end_date || new Date(sub.end_date) > new Date()),
      }));
      res.json({
        success: true,
        payments: activeSubs,
      });
    } catch (error) {
      console.error("Error fetching organization payments:", error);
      res.status(500).json({ error: "Failed to fetch organization payments" });
    }
  },
);

export default router;
