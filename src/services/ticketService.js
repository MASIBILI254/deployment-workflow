import { supabase } from "../config/supabase.js";
import { getBranchById, createTicket } from "../utils/database.js";
import { generateId } from "../utils/auth.js";
import { joinQueueWithEngine } from "./engineService.js";
import { getServiceCreditCost, debitCredits } from "./financialService.js";

export const bookTicket = async ({
  userId,
  customerName,
  serviceId,
  priority = "standard",
  branchId,
  useCredits = true,
}) => {
  if (!serviceId || !branchId) {
    return {
      success: false,
      status: 400,
      error: "customerName, serviceId, and branchId are required",
    };
  }
  //check if serviceId belongs to service_credit_config and select service name from services table.
   const { data: serviceConfig, error: serviceConfigError } = await supabase
    .from("service_credit_config")
    .select(`*,services(name)`)
    .eq("service_id", serviceId)
    .maybeSingle();
    if(serviceConfigError || !serviceConfig) {
    return {
      success: false,
      status: 400,
      message: "Invalid service ID",
    };
  }
  console.log(serviceConfig);
  const service = serviceConfig.services?.name;
  const { data: branch, error: branchError } = await getBranchById(branchId);

  if (branchError || !branch) {
    return {
      success: false,
      status: 400,
      error: "Invalid branch ID",
    };
  }

  const today = new Date().toISOString().split("T")[0];

  const { data: counters } = await supabase
    .from("counters")
    .select("*")
    .eq("branch_id", branchId)
    .eq("status", "active");

  let assignedCounter = null;

  if (counters && counters.length > 0) {
    const { data: servingTickets } = await supabase
      .from("tickets")
      .select("counter")
      .eq("branch_id", branchId)
      .eq("status", "serving")
      .eq("date", today);

    const counterLoad = {};
    servingTickets?.forEach((t) => {
      if (t.counter) {
        counterLoad[t.counter] = (counterLoad[t.counter] || 0) + 1;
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
//
  const { data: serviceRecord } = await supabase
    .from("services")
    .select("id, price, currency")
    .eq("organization_id", branch.organization_id)
    .eq("branch_id", branchId)
    .eq("id", serviceId)
    .eq("status", "active")
    .maybeSingle();

  // Get credit cost from organization config (or default)
  const creditCostResult = await getServiceCreditCost(branch.organization_id, priority);
  const ticketCost = creditCostResult.success ? creditCostResult.data.creditCost : 1;

  if (useCredits && ticketCost > 0) {
    const creditResult = await debitCredits(userId, ticketCost, {
      serviceId,
      branchId,
      priority,
      organizationId: branch.organization_id,
    });

    if (!creditResult.success) {
      return {
        success: false,
        status: 402,
        error: "Insufficient credits to book this ticket",
        required: ticketCost,
        balance: creditResult.balance || 0,
      };
    }
  }

  const ticketId = generateId("tkt");
  const ticketNumber = generateTicketNumber();
//pass service name to ticket creation
  const { data: ticket, error: createError } = await createTicket({
    id: ticketId,
    ticket_number: ticketNumber,
    customer_name: customerName,
    service,
    priority,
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

  const engineResult = await joinQueueWithEngine({
    userId,
    queueId: branchId,
    ticketId,
    priority,
    timestamp: new Date().toISOString(),
  });

  if (!engineResult.success) {
    return {
      success: false,
      status: 503,
      error: "Queue engine unavailable. Please try again later.",
    };
  }

  const enginePosition = engineResult.data.position;

  await supabase
    .from("tickets")
    .update({ position: enginePosition })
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
