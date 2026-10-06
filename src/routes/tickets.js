import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';
import{notifyNextThreeCustomers} from '../services/queueNotificationService.js';
import { rebalanceQueue,getNextTicketFromEngine } from '../services/engineService.js';
import { checkQueueRestrictions, checkRateLimit, checkGlobalRateLimit } from '../middleware/rateLimiter.js';
import { getTickets, updateTicket, getTicketsByUserId,deleteTicket,callNextTicket } from '../utils/database.js';
import { bookTicket } from '../services/ticketService.js';
import { supabase } from '../config/supabase.js';

const router = express.Router();

// Get tickets
router.get('/', authenticateToken, async (req, res) => {
  const { branchId, organizationId, status } = req.query;

  const filters = {};

  if (branchId) {
    filters.branchId = branchId;
  }

  if (organizationId) {
    filters.organizationId = organizationId;
  } else if (req.user.role !== 'super_admin') {
    filters.organizationId = req.user.organizationId;
  }

  if (status) {
    filters.status = status;
  }

  const { data: tickets, error } = await getTickets(filters);

  if (error) {
    return res.status(500).json({ error: 'Failed to fetch tickets' });
  }

  res.json(tickets || []);
});
// get ticket by user id
router.get('/get-ticket/:userId', authenticateToken, async (req, res) => {
  const { userId } = req.params;

  const { data: tickets, error } = await getTicketsByUserId(userId);

  if (error) {
    console.error('Ticket fetch error:', error);
    return res.status(500).json({ error: 'Failed to fetch tickets' });
  }

  res.json(tickets || []);
});

// book a ticket
router.post('/add-ticket', authenticateToken, async (req, res) => {
  console.log("req.user:", req.user);
  try {
    const userId = req.user.id;
    const name = req.user.name;
    const { customerName, serviceId, priority = 'normal', passTier, channel, branchId, useCredits = true } = req.body;
    const result = await bookTicket({
      userId,
      customerName:name,
      serviceId,
      priority,
      passTier,
      channel,
      branchId,
      useCredits,
    });
    console.log('Book ticket result:', result);
    if (!result.success) {
  return res.status(result.status || 400).json({
    error: result.error || result.message,
    ...(result.balance !== undefined && { balance: result.balance }),
    ...(result.required !== undefined && { required: result.required })
  });
}

    return res.json(result.ticket);
  } catch (error) {
    console.error('Error booking ticket:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update ticket status
router.put('/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { status, counter } = req.body;

  if (!status) {
    return res.status(400).json({ error: 'Status required' });
  }

  const updates = {
    status,
  };

  if (counter) {
    updates.counter = counter;
  }

  if (status === 'serving' && !updates.served_at) {
    updates.served_at = new Date().toISOString();
  }

  if (status === 'completed' && !updates.completed_at) {
    updates.completed_at = new Date().toISOString();
  }

  const { data: ticket, error } = await updateTicket(id, updates);

  if (error) {
    return res.status(500).json({ error: 'Failed to update ticket' });
  }

  if (status === 'completed' || status === 'cancelled') {
    try {
      //delete the ticket from the database after completion or cancellation
      const { data: deletedTicket, error: deleteError } = await deleteTicket(id);
      if(deleteError) {
        console.error('Failed to delete ticket:', deleteError);
      }
      const rebalanceResult = await rebalanceQueue({ queueId: ticket.branch_id });
      if (!rebalanceResult.success) {
        console.error('Queue rebalance failed:', rebalanceResult);
      }
      // Notify next three customers in the queue
       const notificationResult = await notifyNextThreeCustomers(ticket.branch_id);
          if (!notificationResult.success) {
            console.error('Queue notification failed:', notificationResult);
          }
        console.log(
            'Queue notifications:',
            notificationResult
        );
    } catch (rebalanceError) {
      console.error('Queue rebalance exception:', rebalanceError);
    }
  }

  res.json(ticket);
});
//upgrade ticket priority
router.post('/upgrade-priority', authenticateToken, async (req, res) => {
  try {
    const { ticketId, priorityType } = req.body;

    // Validate input
    const allowed = ['VIP', 'VVIP'];
    if (!allowed.includes(priorityType)) {
      return res.status(400).json({ error: 'Invalid priority type' });
    }

    // Fetch ticket
    const { data: ticket, error: ticketError } = await supabase
      .from('tickets')
      .select('*')
      .eq('id', ticketId)
      .single();

    if (ticketError || !ticket) {
      console.error('Ticket fetch error:', ticketError);
      return res.status(404).json({ error: 'Ticket not found' });
    }

    if (ticket.status !== 'waiting') {
      return res.status(400).json({ error: 'Only waiting tickets can be upgraded for priority' });
    }

    const queueRestrictions = await checkQueueRestrictions(ticket.branch_id);
    if (queueRestrictions.restricted) {
      return res.status(403).json({ error: queueRestrictions.message || 'Priority is disabled for this queue' });
    }

    
    const rateLimit = await checkRateLimit(req.user.id, priorityType);
    if (!rateLimit.allowed) {
      return res.status(429).json({ error: rateLimit.message, retryAfter: rateLimit.retryAfter });
    }

    const globalLimit = await checkGlobalRateLimit(req.user.id);
    if (!globalLimit.allowed) {
      return res.status(429).json({ error: globalLimit.message, retryAfter: globalLimit.retryAfter });
    }

    // Check for existing pending transaction
    const { data: existing, error: existingError } = await supabase
      .from('transactions')
      .select('id')
      .eq('ticket_id', ticketId)
      .eq('type', 'PRIORITY_PURCHASE')
      .eq('status', 'PENDING')
      .maybeSingle();

    if (existingError) {
      console.error('Existing transaction check failed:', existingError);
      return res.status(500).json({ error: 'Error checking existing transactions' });
    }

    if (existing) {
      return res.status(400).json({
        error: 'Upgrade already in progress for this ticket'
      });
    }

    // Pricing
    const pricing = {
      'Regular': 100, 
      'VIP': 150,    
      'VVIP':200 
    };

    const amount = pricing[priorityType];

    const txRef = `priority_${ticketId}_${Date.now()}`;

    const { data: txData, error: txError } = await supabase
      .from('transactions')
      .insert({
        id: generateId('txn'),
        reference: txRef,
        type: 'PRIORITY_PURCHASE',
        amount,
        currency: 'NGN',
        status: 'PENDING',
        user_id: req.user.id,
        ticket_id: ticketId,
        organization_id: ticket.organization_id,
        metadata: {
          priority_type: priorityType,
          queue_id: ticket.branch_id
        },
        created_at: new Date().toISOString()
      })
      .select()
      .single();

    if (txError) {
      return res.status(500).json({
        error: 'Failed to create transaction',
        details: txError.message
      });
    }

    // Initialize payment
    const payment = await initializePayment({
      amount,
      email:
        ticket.customer_name.replace(/\s+/g, '_').toLowerCase() +
        '@example.com',
      name: ticket.customer_name,
      phone: '',
      organizationId: ticket.organization_id,
      tx_ref: txRef,
      meta: {
        tx_ref: txRef,
        ticket_id: ticketId,
        user_id: req.user.id,
        queue_id: ticket.branch_id,
        priority_type: priorityType
      }
    });

    if (!payment || !payment.data || !payment.data.link) {
      return res.status(500).json({
        error: 'Payment initialization failed'
      });
    }

    // Success response
    return res.json({
      success: true,
      payment_link: payment.data.link,
      txRef: txRef,
    });

  } catch (error) {
    return res.status(500).json({
      error: 'Internal server error',
      details: error.message
    });
  }
});
// Call next ticket
router.post('/call-next', authenticateToken, async (req, res) => {
    const { branchId, counter } = req.body;

    try {
        if (!branchId) {
            return res.status(400).json({
                error: 'branchId is required'
            });
        }

        const result = await getNextTicketFromEngine({
            queueId: branchId
        });

        if (!result.success) {
            if (result.reason === 'NO_TICKETS') {
                return res.status(404).json({
                    success: false,
                    error: 'NO_TICKETS',
                    message: 'No tickets waiting in this queue'
                });
            }

            return res.status(500).json({
                success: false,
                error: 'Failed to get next ticket from queue engine',
                reason: result.reason
            });
        }

        const nextTicket = result.data;

        if (!nextTicket?.ticket_id) {
            return res.status(500).json({
                success: false,
                error: 'Queue engine returned an invalid ticket'
            });
        }

        // Mark ticket as serving
        const { data: updatedTicket, error: updateError } =
            await updateTicket(nextTicket.ticket_id, {
                status: 'serving',
                counter,
                served_at: new Date().toISOString()
            });

        if (updateError) {
            console.error(
                'Failed to update ticket:',
                updateError
            );

            return res.status(500).json({
                error: 'Failed to update ticket status',
                details: updateError.message
            });
        }

        return res.json({
            success: true,
            ticket: updatedTicket
        });

    } catch (error) {
        console.error('Call next ticket error:', error);

        return res.status(500).json({
            error: 'Internal server error',
            details: error.message
        });
    }
});
function generateTicketNumber() {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const letter = letters[Math.floor(Math.random() * letters.length)];
  const number = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
  return `${letter}-${number}`;
}

// Calculate estimated wait time based on position and priority
function calculateEstimatedWait(queuePosition, priority) {
  // Base wait time: 5 minutes per person ahead
  const baseWaitPerPerson = 5; // minutes
  const priorityMultiplier = {
    'vvip': 0,    // VVIP jumps to front
    'vip': 0.5,   // VIP waits 50% less
    'normal': 1   // Normal waits full time
  };

  const multiplier = priorityMultiplier[priority] || 1;
  const estimatedMinutes = Math.ceil(queuePosition * baseWaitPerPerson * multiplier);

  if (priority === 'vvip') return '0 minutes (Priority)';
  if (priority === 'vip') return `~${Math.ceil(estimatedMinutes * 0.5)} minutes (Priority)`;
  return `~${estimatedMinutes} minutes`;
}

export default router;
