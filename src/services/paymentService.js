import { flutterwaveConfig, getFlutterwaveAuth } from '../config/flutterwave.js';
import { supabase } from '../config/supabase.js';
import { generateId } from '../utils/auth.js';
import { getCreditAllowanceFromPlan, grantCredits, recordServicePayment } from './financialService.js';

export const initializePayment = async ({
  amount,
  currency = 'NGN',
  email,
  name,
  phone,
  organizationId,
  organizationName,
  planId,
  planName,
  description,
  callbackUrl,
  paymentType = 'subscription',
  metadata = {},
}) => {
  try {
    const allowedPaymentTypes = [
      "subscription",
      "queuepass_purchase",
    ];

    if (!allowedPaymentTypes.includes(paymentType)) {
      throw new Error(
        `Invalid payment type. Expected one of: ${allowedPaymentTypes.join(", ")}`
      );
    }

    const txRef = `TX-${generateId("tx")}-${Date.now()}`;

    const txMetadata = {
      organizationId,
      organizationName,
      planId,
      planName,
      paymentType,
      ...metadata,
    };

    const payload = {
      tx_ref: txRef,
      amount: amount.toString(),
      currency: currency,
      payment_options: 'card, mpesa, banktransfer, ussd',
      redirect_url: callbackUrl || `${process.env.FRONTEND_URL || 'http://localhost:5173'}/payment-callback`,
      customer: {
        email,
        name,
        phone,
      },
      customizations: {
        title: 'Qatalyst Subscription',
        logo: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/logo.png`,
      },
      meta: txMetadata,
    };

    const response = await fetch(`${flutterwaveConfig.baseUrl}/payments`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    ...getFlutterwaveAuth(),
  },
  body: JSON.stringify(payload),
});

const data = await response.json();

console.log("========== FLUTTERWAVE DEBUG ==========");
console.log("HTTP Status:", response.status);
console.log("Request Payload:", JSON.stringify(payload, null, 2));
console.log("Flutterwave Response:", JSON.stringify(data, null, 2));
console.log("=======================================");

if (!response.ok || data.status !== 'success') {
  throw new Error(data.message || 'Payment initialization failed');
}

   

    // Check for specific Flutterwave errors
    if (response.status === 401) {
      throw new Error('Invalid authorization key. Please check your Flutterwave API keys in .env file.');
    }
    
    if (data.status === 'error') {
      console.error('Flutterwave API Error:', data.message);
      throw new Error(data.message || 'Payment initialization failed');
    }

    if (data.status === 'success') {
      // Store payment record in database
      await createPaymentRecord({
        id: generateId('pay'),
        organization_id: organizationId,
        user_id: metadata.userId || null,
        pass_id: paymentType === "queuepass_purchase" ? metadata.passId: null,
        plan_id: paymentType === "subscription" ? planId : null,
        tx_ref: txRef,
        amount,
        currency,
        status: 'pending',
        plan_name: planName,
        payment_type: paymentType,
        metadata: txMetadata,
        customer_email: email,
        customer_name: name,
        flw_ref: null,
        payment_method: null,
      });
      
      return {
        success: true,
        data: {
          link: data.data.link,
          txRef: txRef,
          flwRef: data.data.flw_ref,
        },
      };
    } else {
      console.error('Flutterwave payment initialization failed:', data);
      throw new Error(data.message || 'Failed to initialize payment');
    }
  } catch (error) {
    console.error('Flutterwave payment initialization error:', error);
    return {
      success: false,
      error: error.message || 'Failed to initialize payment',
    };
  }
};

/**
 * Verify a payment transaction
 */
export const verifyPayment = async (transactionId) => {
  try {
    const response = await fetch(
      `${flutterwaveConfig.baseUrl}/transactions/${transactionId}/verify`,
      {
        method: 'GET',
        headers: getFlutterwaveAuth(),
      }
    );

    const text = await response.text();

    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error('Invalid response from Flutterwave API');
    }

    if (data.status === 'success') {
      const transaction = data.data;

      return {
        success: true,
        data: {
          txRef: transaction.tx_ref,
          amount: parseFloat(transaction.amount),
          currency: transaction.currency,
          status: transaction.status,
          flwRef: transaction.flw_ref,
          customer: transaction.customer,
          meta: transaction.meta,
        },
      };
    } else {
      throw new Error(data.message || 'Payment verification failed');
    }
  } catch (error) {
    return {
      success: false,
      error: error.message || 'Failed to verify payment',
    };
  }
};
/**
 * Verify payment by reference
 */
export const verifyPaymentByRef = async (txRef) => {
  try {
    console.log("Searching payment with tx_ref:", txRef);
    const response = await fetch(
      `${flutterwaveConfig.baseUrl}/transactions/verify_by_reference?tx_ref=${txRef}`,
      {
        method: 'GET',
        headers: getFlutterwaveAuth(),
      }
    );

    const data = await response.json();
    

    if (data.status === 'success') {
      const transaction = data.data;
      return {
        success: true,
        data: {
          txRef: transaction.tx_ref,
          amount: parseFloat(transaction.amount),
          currency: transaction.currency,
          status: transaction.status,
          flwRef: transaction.flw_ref,
          customer: transaction.customer,
          meta: transaction.meta,
        },
      };
    } else {
      console.error('Flutterwave payment verification failed:', data);
      throw new Error(data.message || 'Payment verification failed');
    }
  } catch (error) {
    return {
      success: false,
      error: error.message || 'Failed to verify payment',
    };
  }
};

/**
 * Create payment record in database
 */
const createPaymentRecord = async (paymentData) => {
  try {
    const { data, error } = await supabase
      .from('payments')
      .insert([paymentData])
      .select()
      .single();

    if (error) {
      console.error('Error creating payment record:', error);
    }
    return data;
  } catch (error) {
    console.error('Error creating payment record:', error);
  }
};

/**
 * Update payment status in database
 */
export const updatePaymentStatus = async (txRef, status, flwRef = null) => {
  try {
    const updateData = {
      status,
      updated_at: new Date().toISOString(),
    };
    
    if (flwRef) {
      updateData.flw_ref = flwRef;
    }

    const { data, error } = await supabase
      .from('payments')
      .update(updateData)
      .eq('tx_ref', txRef)
      .select()
      .single();

    if (error) {
      console.error('Error updating payment status:', error);
    }
    return data;
  } catch (error) {
    console.error('Error updating payment status:', error);
  }
};

/**
 * Get payment history for an organization
 */
export const getPaymentHistory = async (organizationId, limit = 20) => {
  try {
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw error;
    }

    return { success: true, data };
  } catch (error) {
    console.error('Error fetching payment history:', error);
    return {
      success: false,
      error: error.message || 'Failed to fetch payment history',
    };
  }
};

/**
 * Get payment details by transaction reference
 */
export const getPaymentByRef = async (txRef) => {
  try {
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .eq('tx_ref', txRef)
      .maybeSingle();

    if (error) {
      throw error;
    }

    return { success: true, data };
  } catch (error) {
    console.error('Error fetching payment:', error);
    return {
      success: false,
      error: error.message || 'Failed to fetch payment',
    };
  }
};

/**
 * Handle webhook from Flutterwave
 */
export const handleWebhook = async (event, data) => {
  try {
    switch (event) {
      case 'payment.completed':
        await updatePaymentStatus(data.tx_ref, 'successful', data.id || data.flw_ref || null);
        await processWebhookPaymentSuccess(data);
        break;

      case 'payment.failed':
        await updatePaymentStatus(data.tx_ref, 'failed');
        break;

      case 'payment.cancelled':
        await updatePaymentStatus(data.tx_ref, 'cancelled');
        break;

      default:
        console.log(`Unhandled webhook event: ${event}`);
    }

    return { success: true };
  } catch (error) {
    console.error('Webhook handling error:', error);
    return { success: false, error: error.message };
  }
};

const processWebhookPaymentSuccess = async (transactionData) => {
  try {
    const txRef = transactionData.tx_ref;
    const paymentRecordResult = await getPaymentByRef(txRef);

    if (!paymentRecordResult.success || !paymentRecordResult.data) {
      console.error('Payment record not found for webhook tx_ref:', txRef);
      return;
    }

    const paymentRecord = paymentRecordResult.data;
    const paymentType = paymentRecord.payment_type || transactionData.meta?.paymentType;
    const metadata = paymentRecord.metadata || transactionData.meta || {};

    if (paymentType === 'subscription') {
      await handleSuccessfulPayment(transactionData, paymentRecord);
    }

    if (paymentType === 'credit_purchase') {
      const credits = Number(metadata?.credits || 0);
      if (credits > 0) {
        const grantResult = await grantCredits(
          paymentRecord.user_id,
          credits,
          'CREDIT_PURCHASE',
          'Credits purchased via Flutterwave',
          {
            paymentId: paymentRecord.id,
            txRef,
          },
          'CREDIT_PURCHASE'
        );

        if (!grantResult.success) {
          console.error('Failed to grant credits for webhook credit purchase:', grantResult.error);
        }
      } else {
        console.error('No credit quantity found for webhook credit purchase', txRef);
      }
    }

    if (paymentType === 'service') {
      const serviceId = paymentRecord.service_id || metadata.serviceId;
      const serviceName = paymentRecord.plan_name || metadata.serviceName;
      const userId = paymentRecord.user_id;
      const organizationId = paymentRecord.organization_id;
      const customerName = paymentRecord.customer_name || metadata?.customerName || metadata?.customer_name;
      const customerEmail = paymentRecord.customer_email || metadata?.customerEmail || metadata?.customer_email;

      if (serviceId && organizationId && userId) {
        const servicePaymentResult = await recordServicePayment({
          userId,
          organizationId,
          serviceId,
          serviceName,
          amount: parseFloat(transactionData.amount),
          currency: transactionData.currency,
          paymentMethod: 'flutterwave',
          reference: txRef,
          customerName,
          customerEmail,
        });

        if (!servicePaymentResult.success) {
          console.error('Failed to record service payment from webhook:', servicePaymentResult.error);
        }
      } else {
        console.error('Missing service payment webhook metadata', { serviceId, organizationId, userId });
      }
    }
  } catch (error) {
    console.error('Error processing webhook payment success:', error);
  }
};

/**
 * Handle successful payment - activate subscription
 */
const handleSuccessfulPayment = async (transactionData, paymentRecord) => {
  try {
    const meta = paymentRecord?.metadata || transactionData.meta;
    if (!meta || !meta.organizationId || !meta.planId) {
      return;
    }

    const organizationId = meta.organizationId;
    const planId = meta.planId;

    const { data: existingSub } = await supabase
      .from('organization_subscriptions')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (existingSub) {
      await supabase
        .from('organization_subscriptions')
        .update({
          plan_id: planId,
          status: 'active',
          start_date: new Date(),
          end_date: new Date(new Date().setMonth(new Date().getMonth() + 12)),
          auto_renew: true,
          updated_at: new Date(),
        })
        .eq('organization_id', organizationId);
    } else {
      await supabase
        .from('organization_subscriptions')
        .insert([{ 
          id: generateId('sub'),
          organization_id: organizationId,
          plan_id: planId,
          status: 'active',
          start_date: new Date(),
          end_date: new Date(new Date().setMonth(new Date().getMonth() + 12)),
          auto_renew: true,
        }]);
    }

    const { data: planDetails, error: planError } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('id', planId)
      .single();

    if (!planError && planDetails) {
      const creditsToGrant = getCreditAllowanceFromPlan(planDetails);
      if (creditsToGrant > 0) {
        const grantResult = await grantCredits(
          paymentRecord.user_id,
          creditsToGrant,
          'SUBSCRIPTION',
          `Credits granted from ${planDetails.name} subscription`,
          {
            paymentId: paymentRecord.id,
            txRef: transactionData.tx_ref,
            planId,
          },
          'SUBSCRIPTION_CREDIT'
        );

        if (!grantResult.success) {
          console.error('Failed to grant subscription credits from webhook:', grantResult.error);
        }
      }
    }
  } catch (error) {
    console.error('Error handling successful payment:', error);
  }
};

/**
 * Create refund (if needed)
 */
export const createRefund = async (transactionId, amount, reason) => {
  try {
    const response = await fetch(
      `${flutterwaveConfig.baseUrl}/transactions/${transactionId}/refund`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getFlutterwaveAuth(),
        },
        body: JSON.stringify({
          amount: amount.toString(),
          reason,
        }),
      }
    );

    const data = await response.json();

    if (data.status === 'success') {
      return {
        success: true,
        data: data.data,
      };
    } else {
      throw new Error(data.message || 'Refund failed');
    }
  } catch (error) {
    console.error('Flutterwave refund error:', error);
    return {
      success: false,
      error: error.message || 'Failed to process refund',
    };
  }
};