import { supabase } from '../config/supabase.js';
import { processPriorityWithEngine } from '../services/engineService.js';
import { recordTransaction, calculateRevenueSplit } from '../services/financialService.js';
import { generateId } from '../utils/auth.js';

/**
 * Handle Flutterwave webhook events
 * This is the critical bridge: Payment Verified → Queue Engine Triggered
 */
export const handleFlutterwaveWebhook = async (req, res) => {
  try {
    const signature = req.headers['verif-hash'];

    if (!signature || signature !== process.env.FLUTTERWAVE_SECRET_KEY) {
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const event = req.body;

    const eventType = event.event?.trim().toLowerCase();
    switch (eventType) {
      case 'charge.completed':
        if (event.data?.status === 'successful') {
          await handlePaymentSuccess(event.data);
        } else {
          await handlePaymentFailure(event.data);
        }
        break;

      case 'charge.failed':
        await handlePaymentFailure(event.data);
        break;

      case 'refund':
        await handleRefund(event.data);
        break;

      default:
        console.log(`Unhandled webhook event: ${event.event}`);
    }
    return res.status(200).json({ received: true });

  } catch (error) {
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
};
const handlePaymentSuccess = async (paymentData) => {
  try {
    const { tx_ref, amount, status, currency } = paymentData;

    if (status !== 'successful') {
      console.log('Ignoring non-success status');
      return;
    }

    // Find transaction
    const { data: transaction, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('reference', tx_ref)
      .single();

    if (error || !transaction) {
      console.error('Transaction not found:', tx_ref);
      return;
    }

    // Prevent double processing
    if (transaction.status === 'COMPLETED') {
      console.log('Transaction already completed:', tx_ref);
      return;
    }

    // Validate amount
    if (parseFloat(transaction.amount) !== parseFloat(amount)) {
      console.error('Amount mismatch');
      return;
    }

    // Update transaction
    await supabase
      .from('transactions')
      .update({
        status: 'COMPLETED',
        completed_at: new Date().toISOString(),
      })
      .eq('id', transaction.id);

    // Route by type
    if (transaction.type === 'PRIORITY_PURCHASE') {
      await processPriorityUpgrade(transaction, paymentData);
    }

    console.log(`Transaction completed: ${tx_ref}`);

  } catch (error) {
    console.error('handlePaymentSuccess error:', error);
  }
};

const processPriorityUpgrade = async (transaction, paymentData) => {
  try {
    const { ticket_id, user_id, organization_id } = transaction;

    const { data: ticket, error } = await supabase
      .from('tickets')
      .select('*')
      .eq('id', ticket_id)
      .single();

    if (error || !ticket) {
      console.error('Ticket not found');
      return;
    }

    const priorityType = paymentData.amount >= 200 ? 'VVIP' : 'VIP';
    const boost = priorityType === 'VVIP' ? 5 : 3;

    const result = await processPriorityWithEngine({
      userId: user_id,
      queueId: ticket.branch_id,
      ticketId: ticket_id,
      priorityType,
      currentPosition: ticket.position || 0,
      constraints: {
        maxBoost: boost,
        priorityWindow: 20,
        restricted: false,
      },
      metadata: {
        txRef: paymentData.tx_ref,
        source: 'flutterwave_webhook',
      },
    });

    if (result.success) {
      await supabase
        .from('tickets')
        .update({
          priority: priorityType.toLowerCase(),
          position: result.data.new_position,
          priority_upgraded_at: new Date().toISOString(),
        })
        .eq('id', ticket_id);

      console.log(`Priority upgraded: ${ticket_id}`);
    } else {
      console.error('Engine rejected upgrade:', result.reason);
    }

  } catch (error) {
    console.error('processPriorityUpgrade error:', error);
  }
};


const handlePaymentFailure = async (paymentData) => {
  try {
    const { tx_ref } = paymentData;

    await supabase
      .from('transactions')
      .update({
        status: 'FAILED',
        failed_at: new Date().toISOString(),
      })
      .eq('reference', tx_ref);

    console.log(`❌ Payment failed: ${tx_ref}`);

  } catch (error) {
    console.error('❌ handlePaymentFailure error:', error);
  }
};

/**
 * ----------------------------
 * REFUND HANDLER (basic)
 * ----------------------------
 */
const handleRefund = async (paymentData) => {
  try {
    const { tx_ref } = paymentData;

    console.log(`💸 Refund received: ${tx_ref}`);

    await supabase
      .from('transactions')
      .update({
        status: 'REFUNDED',
      })
      .eq('reference', tx_ref);

  } catch (error) {
    console.error('❌ handleRefund error:', error);
  }
};
export default {
  handleFlutterwaveWebhook,
};