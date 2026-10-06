import { supabase } from "../config/supabase.js";
import { getBranchById, createTicket } from "../utils/database.js";
import { generateId } from "../utils/auth.js";
import { joinQueueWithEngine } from "./engineService.js";
import {
  getServiceCreditCost,
  debitCredits,
  recordTransaction,
  getQueuePassTier,
  canBookQueuePass,
} from "./financialService.js";

export const bookTicket = async ({
  userId,
  customerName,
  serviceId,
  priority = "standard",
  passTier,
  channel = "mobile",
  branchId,
  useCredits = true,
}) => {
  try {
    if (!serviceId || !branchId) {
      return {
        success: false,
        status: 400,
        error: "serviceId and branchId are required",
      };
    }

    const normalizedTier = getQueuePassTier(passTier || priority || "free");
    const normalizedChannel = String(channel || "mobile").trim().toLowerCase();

    if (!canBookQueuePass({ name: normalizedTier.label }, normalizedChannel)) {
      return {
        success: false,
        status: 403,
        error: "Free Pass is only bookable from the kiosk channel",
      };
    }

    // Validate service
    const { data: serviceConfig, error: serviceConfigError } = await supabase
      .from("service_credit_config")
      .select(`*, services(name)`)
      .eq("service_id", serviceId)
      .maybeSingle();

    if (serviceConfigError || !serviceConfig) {
      return {
        success: false,
        status: 400,
        error: "Invalid service ID",
      };
    }

    const service = serviceConfig.services?.name;

    // Get branch
    const { data: branch, error: branchError } = await getBranchById(branchId);

    if (branchError || !branch) {
      return {
        success: false,
        status: 400,
        error: "Invalid branch ID",
      };
    }

    const today = new Date().toISOString().split("T")[0];

    // Find available counter
    const { data: counters } = await supabase
      .from("counters")
      .select("*")
      .eq("branch_id", branchId)
      .eq("status", "active");

    let assignedCounter = null;

    if (counters?.length) {
      const { data: servingTickets } = await supabase
        .from("tickets")
        .select("counter")
        .eq("branch_id", branchId)
        .eq("status", "serving")
        .eq("date", today);

      const counterLoad = {};

      servingTickets?.forEach((ticket) => {
        if (ticket.counter) {
          counterLoad[ticket.counter] = (counterLoad[ticket.counter] || 0) + 1;
        }
      });

      let minLoad = Infinity;

      for (const counter of counters) {
        const load = counterLoad[counter.id] || 0;

        if (load < minLoad) {
          minLoad = load;
          assignedCounter = counter;
        }
      }
    }

    // Credit cost
    const creditCostResult = await getServiceCreditCost(
      branch.organization_id,
      normalizedTier.key,
    );

    const ticketCost = creditCostResult.success
      ? creditCostResult.data.creditCost
      : normalizedTier.credits;

    // Generate ticket
    const ticketId = generateId("tkt");
    const ticketNumber = generateTicketNumber();

    // Create ticket FIRST
    const { data: ticket, error: createError } = await createTicket({
      id: ticketId,
      ticket_number: ticketNumber,
      customer_name: customerName,
      service,
      priority: normalizedTier.key,
      pass_tier: normalizedTier.key,
      channel: normalizedChannel,
      status: "waiting",
      branch_id: branchId,
      organization_id: branch.organization_id,
      counter: assignedCounter?.id || null,
      user_id: userId,
      created_at: new Date().toISOString(),
      date: today,
    });

    if (createError) {
      console.error("Error creating ticket:", createError);
      return {
        success: false,
        status: 500,
        error: "Failed to create ticket",
      };
    }
    

    // Debit wallet
    if (useCredits && ticketCost > 0) {
      const creditResult = await debitCredits(userId, ticketCost);

      if (!creditResult.success) {
        await supabase.from("tickets").delete().eq("id", ticketId);

        return {
          success: false,
          status: 402,
          error: "Insufficient credits",
          required: ticketCost,
          balance: creditResult.balance || 0,
        };
      }

      // Record transaction
      const transactionResult = await recordTransaction({
        userId,
        organizationId: branch.organization_id,
        ticketId,
        type: "TICKET_CREDIT_DEBIT",
        amount: ticketCost,
        currency: "NGN",
        status: "COMPLETED",
        paymentMethod: "credits",
        description: "Ticket booking paid with credits",
        metadata: {
          serviceId,
          branchId,
          priority: normalizedTier.key,
          passTier: normalizedTier.key,
          channel: normalizedChannel,
          balanceBefore: creditResult.previousBalance,
          balanceAfter: creditResult.balance,
        },
      });

      if (!transactionResult.success) {
        // Refund credits
        await creditCredits(userId, ticketCost);

        // Delete ticket
        await supabase.from("tickets").delete().eq("id", ticketId);

        return {
          success: false,
          status: 500,
          error: "Failed to record transaction",
        };
      }
    }

    // Join queue engine
    const engineResult = await joinQueueWithEngine({
      userId,
      queueId: branchId,
      ticketId,
      priority: normalizedTier.key,
      timestamp: new Date().toISOString(),
    });

    if (!engineResult.success) {
      // Refund credits
      if (useCredits && ticketCost > 0) {
        await creditCredits(userId, ticketCost);
      }

      // Delete ticket
      await supabase.from("tickets").delete().eq("id", ticketId);

      return {
        success: false,
        status: 503,
        error: "Queue engine unavailable. Please try again later.",
      };
    }

    const enginePosition = engineResult.data.position;

    await supabase
      .from("tickets")
      .update({
        position: enginePosition,
      })
      .eq("id", ticketId);

    return {
      success: true,
      ticket: {
        ...ticket,
        position: enginePosition,
        queue_position: enginePosition,
        estimated_wait: calculateEstimatedWait(enginePosition, priority),
        counter: assignedCounter ? { name: assignedCounter.name } : null,
        credits_used: useCredits ? ticketCost : 0,
      },
    };
  } catch (error) {
    return {
      success: false,
      status: 500,
      error: error.message,
    };
  }
};

const generateTicketNumber = () => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const letter = letters[Math.floor(Math.random() * letters.length)];
  const number = String(Math.floor(Math.random() * 1000)).padStart(3, "0");
  return `${letter}-${number}`;
};

const calculateEstimatedWait = (queuePosition, priority) => {
  const baseWaitPerPerson = 5;
  const priorityMultiplier = {
    vvip: 0,
    vip: 0.5,
    normal: 1,
  };

  const multiplier = priorityMultiplier[priority] || 1;
  const estimatedMinutes = Math.ceil(
    queuePosition * baseWaitPerPerson * multiplier,
  );

  if (priority === "vvip") return "0 minutes (Priority)";
  if (priority === "vip")
    return `~${Math.ceil(estimatedMinutes * 0.5)} minutes (Priority)`;
  return `~${estimatedMinutes} minutes`;
};
