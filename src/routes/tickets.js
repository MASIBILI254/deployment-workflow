import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';
import { initializePayment } from '../services/paymentService.js';
import { getTickets, createTicket, updateTicket, getBranchById } from '../utils/database.js';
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

// book a ticket
router.post('/add-ticket', authenticateToken, async (req, res) => {
  try {
    const { customerName, service, priority = 'normal', branchId } = req.body;

    if (!customerName || !service || !branchId) {
      return res.status(400).json({
        error: 'customerName, service, and branchId are required'
      });
    }

    const orgId = req.user.organizationId;

    const { data: branch, error: branchError } = await getBranchById(branchId);

    if (branchError || !branch) {
      return res.status(400).json({ error: 'Invalid branch ID' });
    }

    if (branch.organization_id !== orgId) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    const today = new Date().toISOString().split('T')[0];

    const { data: counters } = await supabase
      .from('counters')
      .select('*')
      .eq('branch_id', branchId)
      .eq('status', 'active');

    let assignedCounter = null;

    if (counters && counters.length > 0) {
      const { data: servingTickets } = await supabase
        .from('tickets')
        .select('counter')
        .eq('branch_id', branchId)
        .eq('status', 'serving')
        .eq('date', today);

      const counterLoad = {};

      servingTickets?.forEach(t => {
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
    const ticketId = generateId('tkt');
    const ticketNumber = generateTicketNumber();

    const { data: ticket, error: createError } = await createTicket({
      id: ticketId,
      ticket_number: ticketNumber,
      customer_name: customerName,
      service,
      priority,
      status: 'waiting',
      branch_id: branchId,
      organization_id: orgId,
      counter: assignedCounter?.id || null,
      position: null || 0,
      created_at: new Date().toISOString(),
      date: today,
    });

    if (createError) {
      return res.status(500).json({ error: 'Failed to create ticket' });
    }

    let enginePosition = null;

    try {
      const engineRes = await fetch(`${process.env.QUEUE_ENGINE_URL}/engine/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'JOIN_QUEUE',
          data: {
            user_id: req.user.id,
            queue_id: branchId,
            ticket_id: ticketId,
            priority: priority,
            timestamp: new Date().toISOString()
          }
        }),
      });

      const engineData = await engineRes.json();

      if (engineData.status === 'success') {
        enginePosition = engineData.data.new_position;

        await supabase
          .from('tickets')
          .update({ position: enginePosition })
          .eq('id', ticketId);
      } else {
        console.error('Engine rejected:', engineData);
      }

    } catch (engineError) {
      console.error('Queue engine error:', engineError.message);
    }
    return res.status(201).json({
      ...ticket,
      queue_position: enginePosition,
      counter_number: assignedCounter?.name || 'To be assigned',
      message: 'Ticket created successfully'
    });

  } catch (error) {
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

  res.json(ticket);
});
//upgrade ticket priority
router.post('/upgrade-priority', authenticateToken, async (req, res) => {
  try {
    const { ticketId, priorityType } = req.body;

    // Validate input
    const allowed = ['vip', 'vvip'];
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
      vip: 150,
      vvip: 200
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
        metadata: {
          priority_type: priorityType,
          queue_id: ticket.branch_id
        },
        created_at: new Date().toISOString()
      })
      .select()
      .single();

    if (txError) {
      console.error('Transaction creation failed:', txError);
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
