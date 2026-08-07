import { supabase, supabaseService } from '../config/supabase.js';
import { processPriorityWithEngine } from '../services/engineService.js';
import { recordTransaction, calculateRevenueSplit, recordServicePayment, recordPriorityRevenueSplit, 
  grantCredits, getCreditAllowanceFromPlan, processQueuePassPurchase } from '../services/financialService.js';
import { checkQueueRestrictions } from '../middleware/rateLimiter.js';
import { generateId } from '../utils/auth.js';
import { verifyPaymentByRef, updatePaymentStatus } from './paymentService.js';
import {
  getRawBodyString,
  parseWebhookPayload,
  validateFlutterwaveSignature,
} from './flutterwaveWebhookUtils.js';

export const handleFlutterwaveWebhook = async (req, res) => {
  try {
    const signature = req.headers['verif-hash'];
    const rawBody = getRawBodyString(req.body);

    if (!validateFlutterwaveSignature(rawBody, signature)) {
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const event = parseWebhookPayload(req.body);
    if (!event) {
      return res.status(400).json({ error: 'Invalid webhook payload' });
    }

    const eventType = String(event.event || '').trim().toLowerCase();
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
    console.error('handleFlutterwaveWebhook error:', error);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
};
const handlePaymentSuccess = async (paymentData) => {
  try {
    const { tx_ref, amount, status } = paymentData;

    if (status !== 'successful') {
      console.log('Ignoring non-success status');
      return;
    }

    const verificationResult = await verifyPaymentByRef(tx_ref);
    if (!verificationResult.success) {
      console.error('Flutterwave verification failed:', verificationResult.error);
      return;
    }

    const verified = verificationResult.data;
    if (verified.status !== 'successful') {
      console.error('Verified transaction status is not successful:', verified.status);
      return;
    }

    if (parseFloat(verified.amount) !== parseFloat(amount)) {
      console.error('Amount mismatch between webhook and verification payload');
      return;
    }

    await updatePaymentStatus(verified.txRef, 'successful', verified.flwRef);

    const { data: paymentRecord, error: paymentError } = await supabaseService
      .from('payments')
      .select('*')
      .eq('tx_ref', tx_ref)
      .single();

    if (paymentError || !paymentRecord) {
      console.error('Payment record not found for tx_ref:', tx_ref);
    }

    if (paymentRecord?.payment_type === 'service') {
      const serviceId = paymentRecord.service_id || verified.meta?.serviceId;
      const serviceName = paymentRecord.plan_name || verified.meta?.serviceName;
      const userId = paymentRecord.user_id;
      const organizationId = paymentRecord.organization_id;
      const customerName = paymentRecord.customer_name || verified.customer?.name;
      const customerEmail = paymentRecord.customer_email || verified.customer?.email;

      if (!serviceId || !organizationId || !userId) {
        console.error('Missing service payment metadata:', {
          serviceId,
          organizationId,
          userId,
        });
      } else {
        const servicePaymentResult = await recordServicePayment({
          userId,
          organizationId,
          serviceId,
          serviceName,
          amount: parseFloat(verified.amount),
          currency: verified.currency,
          paymentMethod: 'flutterwave',
          reference: tx_ref,
          customerName,
          customerEmail,
        });

        if (!servicePaymentResult.success) {
          console.error('Failed to record service payment from webhook:', servicePaymentResult.error);
        } else {
          console.log(`Service payment processed by webhook for tx_ref: ${tx_ref}`);
        }
      }
    }

    // Handle QueuePass purchases
    if (paymentRecord?.payment_type === 'queue_pass_purchase' || verified.meta?.type === 'queue_pass_purchase') {
      const passId = paymentRecord?.pass_id || verified.meta?.passId;
      const userId = paymentRecord?.user_id || verified.meta?.userId;

      if (!passId || !userId) {
        console.error('Missing queue pass purchase metadata:', {
          passId,
          userId,
        });
      } else {
        const purchaseResult = await processQueuePassPurchase({
          userId,
          passId,
          flutterWaveReference: tx_ref,
          amountPaid: parseFloat(verified.amount),
        });

        if (!purchaseResult.success) {
          console.error('Failed to process queue pass purchase from webhook:', purchaseResult.error);
        } else {
          console.log(`Queue pass purchase processed by webhook for tx_ref: ${tx_ref}`);
        }
      }
    }

    // Find transaction
    const { data: transaction, error } = await supabaseService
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

    // Update transaction
    await supabaseService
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

    const queueRestrictions = await checkQueueRestrictions(ticket.branch_id);

    const result = await processPriorityWithEngine({
      userId: user_id,
      queueId: ticket.branch_id,
      ticketId: ticket_id,
      priorityType,
      currentPosition: ticket.position || 0,
      constraints: {
        maxBoost: boost,
        priorityWindow: 20,
        restricted: queueRestrictions.restricted,
      },
      metadata: {
        txRef: paymentData.tx_ref,
        source: 'flutterwave_webhook',
      },
    });

    if (!result.success) {
      console.error('Engine rejected upgrade:', result.reason, result.message);
      return;
    }

    const splitResult = await recordPriorityRevenueSplit({
      transactionId: transaction.id,
      organizationId: organization_id,
      userId: user_id,
      ticketId: ticket_id,
      amount: parseFloat(paymentData.amount),
      currency: paymentData.currency || 'NGN',
      paymentMethod: 'flutterwave',
      reference: transaction.reference || paymentData.tx_ref,
      priorityType,
    });

    if (!splitResult.success) {
      console.error('Priority revenue split could not be recorded:', splitResult.error);
    }

    await supabase
      .from('tickets')
      .update({
        priority: priorityType.toLowerCase(),
        position: result.data.new_position,
        priority_upgraded_at: new Date().toISOString(),
      })
      .eq('id', ticket_id);

    console.log(`Priority upgraded: ${ticket_id}`);

  } catch (error) {
    console.error('processPriorityUpgrade error:', error);
  }
};


const handlePaymentFailure = async (paymentData) => {
  try {
    const { tx_ref } = paymentData;

    await updatePaymentStatus(tx_ref, 'failed');

    await supabaseService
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

    await updatePaymentStatus(tx_ref, 'refunded');

    await supabaseService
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