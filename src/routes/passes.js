import express from "express";
import { supabase } from "../config/supabase.js";
import { authenticateToken, authorize } from "../middleware/auth.js";
import { generateId } from "../utils/auth.js";
import {
  getQueuePassCatalogue,
  processQueuePassPurchase,
  getQueuePassPurchaseHistory,
  getServiceCreditCost,
} from "../services/financialService.js";
import {
  initializePayment,
  verifyPaymentByRef,
} from "../services/paymentService.js";

const router = express.Router();

// GET /passes - Get available QueuePasses for customer

router.get("/", authenticateToken, async (req, res) => {
  try {
    const { organizationId } = req.query;

    // Get org ID from user or query param
    const orgId = organizationId || req.user.organizationId;

    const result = await getQueuePassCatalogue(orgId);

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    return res.json({
      passes: result.data,
      count: result.data.length,
    });
  } catch (error) {
    console.error("Get passes error:", error);
    return res.status(500).json({ error: "Failed to fetch passes" });
  }
});

/**
 * GET /passes/my-purchases - Get user's QueuePass purchase history
 */
router.get("/my-purchases", authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { limit = 50 } = req.query;

    const result = await getQueuePassPurchaseHistory(userId, {
      limit: parseInt(limit, 10),
    });

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    return res.json(result.data);
  } catch (error) {
    console.error("Get pass purchases error:", error);
    return res.status(500).json({ error: "Failed to fetch purchases" });
  }
});

/**
 * POST /passes/purchase-preview - Preview purchase breakdown
 * Shows price breakdown with revenue split
 */
router.post("/purchase-preview", authenticateToken, async (req, res) => {
  try {
    const { passId } = req.body;

    if (!passId) {
      return res.status(400).json({ error: "passId is required" });
    }

    // Get pass details
    const { data: pass, error: passError } = await supabase
      .from("queue_passes")
      .select("*")
      .eq("id", passId)
      .eq("is_active", true)
      .single();

    if (passError || !pass) {
      return res.status(404).json({ error: "Queue pass not found" });
    }

    // Calculate breakdown
    const subtotal = pass.price;
    const platformFee = 0; // Flutterwave handles fees
    const total = subtotal + platformFee;

    const revenueSplit = {
      total,
      organization: Math.round((total * 70) / 100),
      platform: Math.round((total * 30) / 100),
    };

    return res.json({
      pass: {
        id: pass.id,
        name: pass.name,
        description: pass.description,
      },
      pricing: {
        subtotal,
        platformFee,
        total,
      },
      credits: {
        base: pass.credits_granted,
        bonus: pass.bonus_credits,
        total: pass.credits_granted + pass.bonus_credits,
      },
      revenueSplit,
    });
  } catch (error) {
    console.error("Purchase preview error:", error);
    return res.status(500).json({ error: "Failed to generate preview" });
  }
});

/**
 * POST /passes/initiate-purchase - Start QueuePass purchase with Flutterwave
 */
router.post("/initiate-purchase", authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { passId } = req.body;

    if (!passId) {
      return res.status(400).json({ error: "passId is required" });
    }

    // Get user
    const { data: user, error: userError } = await supabase
      .from("users")
      .select("id, email, name")
      .eq("id", userId)
      .single();

    if (userError || !user) {
      return res.status(404).json({ error: "User not found" });
    }

    // Get pass
    const { data: pass, error: passError } = await supabase
      .from("queue_passes")
      .select("*")
      .eq("id", passId)
      .eq("is_active", true)
      .single();

    if (passError || !pass) {
      return res.status(404).json({ error: "Queue pass not found" });
    }

    // Initialize Flutterwave payment
    const paymentResult = await initializePayment({
      userId,
      email: user.email,
      amount: pass.price,
      currency: pass.currency || "NGN",
      description: `QueuePass Purchase: ${pass.name}`,
      metadata: {
        type: "queue_pass_purchase",
        passId,
        passName: pass.name,
        credits: pass.credits_granted + pass.bonus_credits,
      },
    });

    if (!paymentResult.success) {
      return res.status(400).json({ error: paymentResult.error });
    }

    return res.json({
      success: true,
      payment: paymentResult.data,
    });
  } catch (error) {
    console.error("Initiate purchase error:", error);
    return res.status(500).json({ error: "Failed to initiate payment" });
  }
});

/**
 * POST /passes/confirm-purchase - Verify payment and grant credits
 */
router.post("/confirm-purchase", authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { txRef, passId } = req.body;

    if (!txRef || !passId) {
      return res.status(400).json({
        error: "txRef and passId are required",
      });
    }

    // Verify payment with Flutterwave
    const verifyResult = await verifyPaymentByRef(txRef);
    console.log("Verify payment result:", verifyResult);

    if (!verifyResult.success) {
      return res.status(400).json({ error: verifyResult.error });
    }

    const payment = verifyResult.data;

    // Process purchase and grant credits
    const purchaseResult = await processQueuePassPurchase({
      userId,
      passId,
      flutterWaveReference: flutterwaveReference,
      amountPaid: payment.amount,
    });

    if (!purchaseResult.success) {
      return res.status(500).json({ error: purchaseResult.error });
    }

    return res.json({
      success: true,
      data: purchaseResult.data,
    });
  } catch (error) {
    console.error("Confirm purchase error:", error);
    return res.status(500).json({ error: "Failed to confirm purchase" });
  }
});


 //POST /passes/admin/create - Create new QueuePass
router.post(
  "/admin/create",
  authenticateToken,
  authorize("super_admin"),
  async (req, res) => {
    try {
      const {
        name,
        description,
        price,
        credits,
        bonusCredits = 0,
        isPopular = false,
        organizationId = null,
      } = req.body;

      if (!name || price === undefined || credits === undefined) {
        return res.status(400).json({
          error: "name, price, and credits are required",
        });
      }

      const passId = generateId("pass");

      const { data: pass, error } = await supabase
        .from("queue_passes")
        .insert([
          {
            id: passId,
            name,
            description,
            price: Number(price),
            currency: "NGN",
            credits_granted: Number(credits),
            bonus_credits: Number(bonusCredits),
            is_popular: isPopular,
            organization_id: organizationId,
            is_active: true,
            created_at: new Date().toISOString(),
          },
        ])
        .select()
        .single();

      if (error) {
        return res.status(500).json({ error: "Failed to create pass" });
      }

      return res.status(201).json(pass);
    } catch (error) {
      console.error("Create pass error:", error);
      return res.status(500).json({ error: "Failed to create pass" });
    }
  },
);

/**
 * PUT /passes/admin/:passId - Update QueuePass
 */
router.put(
  "/admin/:passId",
  authenticateToken,
  authorize("super_admin"),
  async (req, res) => {
    try {
      const { passId } = req.params;
      const {
        name,
        description,
        price,
        credits,
        bonusCredits,
        isPopular,
        isActive,
      } = req.body;

      const updateData = {};
      if (name !== undefined) updateData.name = name;
      if (description !== undefined) updateData.description = description;
      if (price !== undefined) updateData.price = Number(price);
      if (credits !== undefined) updateData.credits_granted = Number(credits);
      if (bonusCredits !== undefined)
        updateData.bonus_credits = Number(bonusCredits);
      if (isPopular !== undefined) updateData.is_popular = isPopular;
      if (isActive !== undefined) updateData.is_active = isActive;
      updateData.updated_at = new Date().toISOString();

      const { data: pass, error } = await supabase
        .from("queue_passes")
        .update(updateData)
        .eq("id", passId)
        .select()
        .single();

      if (error) {
        return res.status(500).json({ error: "Failed to update pass" });
      }

      return res.json(pass);
    } catch (error) {
      console.error("Update pass error:", error);
      return res.status(500).json({ error: "Failed to update pass" });
    }
  },
);

/**
 * DELETE /passes/admin/:passId - Delete QueuePass
 */
router.delete(
  "/admin/:passId",
  authenticateToken,
  authorize("super_admin"),
  async (req, res) => {
    try {
      const { passId } = req.params;

      const { error } = await supabase
        .from("queue_passes")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", passId);

      if (error) {
        return res.status(500).json({ error: "Failed to delete pass" });
      }

      return res.json({ success: true, message: "Queue pass deleted" });
    } catch (error) {
      console.error("Delete pass error:", error);
      return res.status(500).json({ error: "Failed to delete pass" });
    }
  },
);

/**
 * POST /passes/admin/service-config - Configure service credit cost per organization
 */
router.post(
  "/admin/service-config",
  authenticateToken,
  authorize("org_admin"),
  async (req, res) => {
    try {
      const { serviceType, creditCost } = req.body;
      const organizationId = req.user.organizationId;

      if (!serviceType || creditCost === undefined) {
        return res.status(400).json({
          error: "serviceType and creditCost are required",
        });
      }

      const configId = generateId("svc_cfg");

      // Check if config already exists for this org and service type
      const { data: existing } = await supabase
        .from("service_credit_config")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("service_type", serviceType)
        .maybeSingle();

      if (existing) {
        // Update existing
        const { data: config, error } = await supabase
          .from("service_credit_config")
          .update({
            credit_cost: Number(creditCost),
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id)
          .select()
          .single();

        if (error) {
          return res.status(500).json({ error: "Failed to update config" });
        }

        return res.json(config);
      } else {
        // Create new
        const { data: config, error } = await supabase
          .from("service_credit_config")
          .insert([
            {
              id: configId,
              organization_id: organizationId,
              service_type: serviceType,
              credit_cost: Number(creditCost),
              is_active: true,
              created_at: new Date().toISOString(),
            },
          ])
          .select()
          .single();

        if (error) {
          return res.status(500).json({ error: "Failed to create config" });
        }

        return res.status(201).json(config);
      }
    } catch (error) {
      console.error("Service config error:", error);
      return res
        .status(500)
        .json({ error: "Failed to configure service credits" });
    }
  },
);

/**
 * GET /passes/admin/service-config - Get organization's service credit config
 */
router.get(
  "/admin/service-config",
  authenticateToken,
  authorize("org_admin"),
  async (req, res) => {
    try {
      const organizationId = req.user.organizationId;

      const { data: configs, error } = await supabase
        .from("service_credit_config")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("is_active", true);

      if (error) {
        return res.status(500).json({ error: "Failed to fetch config" });
      }

      return res.json({
        organizationId,
        configs: configs || [],
        count: configs?.length || 0,
      });
    } catch (error) {
      console.error("Get service config error:", error);
      return res.status(500).json({ error: "Failed to fetch config" });
    }
  },
);

export default router;
