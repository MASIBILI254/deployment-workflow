import { supabase } from '../config/supabase.js';
import { generateId } from '../utils/auth.js';

// Queue Engine configuration
const ENGINE_CONFIG = {
  baseUrl: process.env.QUEUE_ENGINE_URL || 'http://localhost:7000',
  timeout: parseInt(process.env.ENGINE_TIMEOUT || '10000'),
};

/**
 * Process priority with Queue Engine
 * This is the main bridge between Backend and Go Queue Engine
 */
export const processPriorityWithEngine = async ({
  userId,
  queueId,
  ticketId,
  priorityType,
  currentPosition,
  constraints,
  metadata,
}) => {
  try {
    // Build the request payload per API contract
    const queueSnapshot = await getQueueSnapshot(queueId);

    const requestPayload = {
      action: 'APPLY_PRIORITY',
      data: {
        user_id: userId,
        queue_id: queueId,
        ticket_id: ticketId,
        priority_type: priorityType,
        current_position: currentPosition,
        constraints: {
          max_boost: constraints.maxBoost || 5,
          priority_window: constraints.priorityWindow || 20,
          restricted: constraints.restricted || false,
        },
        metadata: {
          payment_verified: metadata?.paymentVerified ?? true,
          request_time: new Date().toISOString(),
          ...metadata,
        },
        queue_snapshot: queueSnapshot,
      },
    };

    console.log('Sending to Queue Engine:', JSON.stringify(requestPayload, null, 2));

    // Call the Queue Engine
    const response = await fetch(`${ENGINE_CONFIG.baseUrl}/engine/process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestPayload),
    });

    const result = await response.json();

    console.log('Queue Engine Response:', JSON.stringify(result, null, 2));

    if (!response.ok || result.status === 'rejected') {
      return {
        success: false,
        reason: result.reason || 'ENGINE_REJECTED',
        message: result.message || 'Queue engine rejected the priority request',
      };
    }

    if (result.status === 'success' && result.data) {
      return {
        success: true,
        data: {
          ticket_id: result.data.ticket_id,
          old_position: result.data.old_position,
          new_position: result.data.new_position,
          queue_snapshot: result.data.queue_snapshot,
          applied_rules: result.data.applied_rules,
        },
      };
    }

    return {
      success: false,
      reason: 'UNKNOWN_ERROR',
      message: 'Unexpected response from Queue Engine',
    };

  } catch (error) {
    console.error('Queue Engine communication error:', error);

    return {
      success: false,
      reason: 'ENGINE_UNAVAILABLE',
      message: `Unable to connect to Queue Engine: ${error.message}`,
    };
  }
};

const normalizeQueuePriority = (priority) => {
  const key = String(priority || 'free').trim().toLowerCase();
  const rankMap = {
    free: 'free',
    normal: 'free',
    regular: 'free',
    standard: 'free',
    quick: 'quick',
    easy: 'easy',
    smart: 'smart',
    premium: 'premium',
    vip: 'smart',
    vvip: 'premium',
  };

  return rankMap[key] || 'free';
};

const getQueueSnapshot = async (queueId) => {
  try {
    const { data, error } = await supabase
      .from('tickets')
      .select('id, position, priority')
      .eq('branch_id', queueId)
      .eq('status', 'waiting')
      .order('position', { ascending: true });

    if (error) {
      console.error('Failed to load queue snapshot:', error);
      return [];
    }

    return (data || []).map((ticket) => ({
      ticket_id: ticket.id,
      position: ticket.position || 0,
      priority: normalizeQueuePriority(ticket.priority),
    }));
  } catch (error) {
    console.error('Queue snapshot query error:', error);
    return [];
  }
};

export const rebalanceQueueWithEngine = async ({ queueId }) => {
  try {
    const queueSnapshot = await getQueueSnapshot(queueId);
    const requestPayload = {
      action: 'REBALANCE_QUEUE',
      data: {
        queue_snapshot: queueSnapshot,
      },
    };

    const response = await fetch(`${ENGINE_CONFIG.baseUrl}/engine/process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestPayload),
    });

    const result = await response.json();

    if (result.status === 'success' && result.data?.updated_snapshot) {
      const updatedSnapshot = result.data.updated_snapshot;

      await Promise.all(updatedSnapshot.map(({ ticket_id, position }) =>
        supabase.from('tickets').update({ position }).eq('id', ticket_id)
      ));

      return {
        success: true,
        data: updatedSnapshot,
      };
    }

    return {
      success: false,
      reason: result.reason || 'ENGINE_REJECTED',
      message: result.message || 'Queue engine rejected rebalance request',
    };
  } catch (error) {
    console.error('Rebalance queue engine error:', error);
    return {
      success: false,
      reason: 'ENGINE_UNAVAILABLE',
      message: `Unable to connect to Queue Engine: ${error.message}`,
    };
  }
};

export const rebalanceLocalQueue = async (queueId) => {
  try {
    const { data: tickets, error } = await supabase
      .from('tickets')
      .select('id, position, priority')
      .eq('branch_id', queueId)
      .eq('status', 'waiting');

    if (error) {
      console.error('Local rebalance query error:', error);
      return {
        success: false,
        reason: 'DB_ERROR',
        message: error.message,
      };
    }

    if (!tickets || tickets.length === 0) {
      return { success: true, data: [] };
    }

    const priorityRank = {
      premium: 5,
      smart: 4,
      easy: 3,
      quick: 2,
      free: 1,
      vvip: 5,
      vip: 4,
      normal: 1,
      standard: 1,
      regular: 1,
    };
    const sorted = [...tickets].sort((a, b) => {
      const rankA = priorityRank[normalizeQueuePriority(a.priority)] || 1;
      const rankB = priorityRank[normalizeQueuePriority(b.priority)] || 1;
      if (rankA !== rankB) return rankB - rankA;
      return (a.position || 0) - (b.position || 0);
    });

    const updatedSnapshot = sorted.map((ticket, index) => ({
      ticket_id: ticket.id,
      position: index + 1,
      priority: ticket.priority,
    }));

    await Promise.all(updatedSnapshot.map(({ ticket_id, position }) =>
      supabase.from('tickets').update({ position }).eq('id', ticket_id)
    ));

    return { success: true, data: updatedSnapshot };
  } catch (error) {
    console.error('Local rebalance error:', error);
    return {
      success: false,
      reason: 'LOCAL_REBALANCE_FAILED',
      message: error.message,
    };
  }
};

export const rebalanceQueue = async ({ queueId }) => {
  const engineResult = await rebalanceQueueWithEngine({ queueId });
  if (engineResult.success) {
    return engineResult;
  }

  return await rebalanceLocalQueue(queueId);
};

/**
 * Join queue via Queue Engine
 */
export const joinQueueWithEngine = async ({
  userId,
  queueId,
  ticketId,
  priority = 'normal',
  timestamp,
}) => {
  try {
    const queueSnapshot = await getQueueSnapshot(queueId);
    const normalizedPriority = normalizeQueuePriority(priority);
    const requestPayload = {
      action: 'JOIN_QUEUE',
      data: {
        user_id: userId,
        queue_id: queueId,
        ticket_id: ticketId,
        priority: normalizedPriority,
        queue_snapshot: queueSnapshot,
        timestamp: timestamp || new Date().toISOString(),
      },
    };

    const response = await fetch(`${ENGINE_CONFIG.baseUrl}/engine/process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestPayload),
    });

    const result = await response.json();

    if (result.status === 'success') {
      return {
        success: true,
        data: {
          ticket_id: result.data.ticket_id,
          position: result.data.position,
          estimated_wait_time: result.data.estimated_wait_time,
        },
      };
    }

    return {
      success: false,
      reason: result.reason,
      message: result.message,
    };

  } catch (error) {
    console.error('Join queue engine error:', error);
    return {
      success: false,
      reason: 'ENGINE_UNAVAILABLE',
      message: `Unable to connect to Queue Engine: ${error.message}`,
    };
  }
};

/**
 * Get next ticket from Queue Engine
 */
export const getNextTicketFromEngine = async ({ queueId }) => {
    try {
        // 1. Get waiting tickets for this branch
        const { data: tickets, error: ticketsError } = await supabase
            .from('tickets')
            .select('*')
            .eq('branch_id', queueId)
            .eq('status', 'waiting')
            .order('position', { ascending: true });

        if (ticketsError) {
            console.error(
                'Failed to fetch waiting tickets:',
                ticketsError
            );

            return {
                success: false,
                reason: ticketsError.message
            };
        }

        // 2. No waiting tickets
        if (!tickets || tickets.length === 0) {
            return {
                success: false,
                reason: 'NO_TICKETS'
            };
        }

        // 3. Create queue snapshot for Go engine
        const queueSnapshot = tickets.map(ticket => ({
           ticket_id: ticket.id,
            priority: ticket.priority,
            position: ticket.position,
            customer_name: ticket.customer_name,
            ticket_number: ticket.ticket_number,
            branch_id: ticket.branch_id,
            status: ticket.status
        }));

        // 4. Send snapshot to Go engine
        const requestPayload = {
            action: 'NEXT_TICKET',
            data: {
                queue_snapshot: queueSnapshot
            }
        };

        const response = await fetch(
            `${ENGINE_CONFIG.baseUrl}/engine/process`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(requestPayload),
            }
        );

        const result = await response.json();

        if (result.status === 'success') {
            return {
                success: true,
                data: result.data
            };
        }

        return {
            success: false,
            reason: result.reason
        };

    } catch (error) {
        console.error('Get next ticket engine error:', error);

        // Fallback
        return getLocalNextTicket(queueId);
    }
};

/**
 * Get queue status from Engine
 */
export const getQueueStatusFromEngine = async ({ queueId }) => {
  try {
    const response = await fetch(`${ENGINE_CONFIG.baseUrl}/queue/status/${queueId}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const result = await response.json();

    return {
      success: true,
      data: result,
    };

  } catch (error) {
    console.error('Get queue status engine error:', error);
    
    // Fallback: get status from database
    return getLocalQueueStatus(queueId);
  }
};

// ============================================
// FALLBACK FUNCTIONS (When Go Engine unavailable)
// ============================================

/**
 * Apply priority locally when engine is unavailable
 */
const applyLocalPriorityLogic = ({ priorityType, currentPosition, constraints }) => {
  const boostMap = { VIP: 3, VVIP: 5 };
  const maxBoost = constraints.maxBoost || boostMap[priorityType] || 3;
  const priorityWindow = constraints.priorityWindow || 20;

  // Check if user is within priority window
  if (currentPosition > priorityWindow) {
    return {
      success: false,
      reason: 'OUTSIDE_PRIORITY_WINDOW',
      message: `User not eligible for priority at position ${currentPosition}. Priority only available for top ${priorityWindow} positions.`,
    };
  }

  // Calculate new position (apply boost, but don't go below 1)
  const newPosition = Math.max(1, currentPosition - maxBoost);

  // Check if boost would exceed max
  if (currentPosition - newPosition > maxBoost) {
    return {
      success: false,
      reason: 'MAX_BOOST_EXCEEDED',
      message: `Priority upgrade would exceed maximum boost of ${maxBoost} positions.`,
    };
  }

  console.log(`[LOCAL FALLBACK] Applying priority: ${priorityType} - Position ${currentPosition} → ${newPosition}`);

  return {
    success: true,
    data: {
      ticket_id: null,
      old_position: currentPosition,
      new_position: newPosition,
      queue_snapshot: [],
      applied_rules: ['local_fallback', 'max_boost_enforced'],
    },
  };
};

/**
 * Assign position locally when engine unavailable
 */
const assignLocalPosition = async (queueId) => {
  try {
    // Get current max position
    const { data: tickets } = await supabase
      .from('tickets')
      .select('position')
      .eq('branch_id', queueId)
      .eq('status', 'waiting')
      .order('position', { ascending: false })
      .limit(1);

    const newPosition = tickets && tickets.length > 0 
      ? (tickets[0].position || 0) + 1 
      : 1;

    return {
      success: true,
      data: {
        ticket_id: null,
        position: newPosition,
        estimated_wait_time: newPosition * 10, // 10 mins per person
      },
    };

  } catch (error) {
    console.error('Local position assignment error:', error);
    return {
      success: true,
      data: {
        ticket_id: null,
        position: 1,
        estimated_wait_time: 10,
      },
    };
  }
};

/**
 * Get next ticket locally when engine unavailable
 */
const getLocalNextTicket = async (queueId) => {
  try {
    const { data: ticket } = await supabase
      .from('tickets')
      .select('*')
      .eq('branch_id', queueId)
      .eq('status', 'waiting')
      .order('priority', { ascending: false }) // VVIP first, then VIP, then normal
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1)
      .single();

    if (ticket) {
      return {
        success: true,
        data: {
          ticket_id: ticket.id,
          ticket_number: ticket.ticket_number,
          customer_name: ticket.customer_name,
          service: ticket.service,
          priority: ticket.priority,
        },
      };
    }

    return {
      success: false,
      reason: 'NO_TICKETS',
    };

  } catch (error) {
    console.error('Local get next ticket error:', error);
    return {
      success: false,
      reason: 'ERROR',
    };
  }
};

/**
 * Get queue status locally when engine unavailable
 */
const getLocalQueueStatus = async (queueId) => {
  try {
    const { data: tickets } = await supabase
      .from('tickets')
      .select('status')
      .eq('branch_id', queueId)
      .eq('date', new Date().toISOString().split('T')[0]);

    const status = {
      waiting: tickets?.filter(t => t.status === 'waiting').length || 0,
      serving: tickets?.filter(t => t.status === 'serving').length || 0,
      completed: tickets?.filter(t => t.status === 'completed').length || 0,
      cancelled: tickets?.filter(t => t.status === 'cancelled').length || 0,
    };

    return {
      success: true,
      data: status,
    };

  } catch (error) {
    console.error('Local queue status error:', error);
    return {
      success: true,
      data: { waiting: 0, serving: 0, completed: 0, cancelled: 0 },
    };
  }
};

export default {
  processPriorityWithEngine,
  joinQueueWithEngine,
  getNextTicketFromEngine,
  getQueueStatusFromEngine,
  ENGINE_CONFIG,
};