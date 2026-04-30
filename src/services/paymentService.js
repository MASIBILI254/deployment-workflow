import { flutterwaveConfig, getFlutterwaveAuth } from '../config/flutterwave.js';
import { supabase } from '../config/supabase.js';
import { generateId } from '../utils/auth.js';

console.log('Flutterwave Config:', {
  hasPublicKey: !!flutterwaveConfig.publicKey,
  hasSecretKey: !!flutterwaveConfig.secretKey,
  secretKeyPrefix: flutterwaveConfig.secretKey?.substring(0, 20),
  baseUrl: flutterwaveConfig.baseUrl,
});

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
}) => {
  try {
    const txRef = `TX-${generateId('tx')}-${Date.now()}`;
    
    const payload = {
      tx_ref: txRef,
      amount: amount.toString(),
      currency: currency,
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
      meta: {
        organizationId,
        organizationName,
        planId,
        planName,
        paymentType: 'subscription',
      },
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
    
    console.log('Flutterwave Response Status:', response.status);
    console.log('Flutterwave Response:', JSON.stringify(data, null, 2));

    // Check for specific Flutterwave errors
    if (response.status === 401) {
      console.error('Authentication Error: Invalid API keys');
      console.error('Secret Key being used:', flutterwaveConfig.secretKey?.substring(0, 10) + '...');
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
        plan_id: planId,
        tx_ref: txRef,
        amount,
        currency,
        status: 'pending',
        plan_name: planName,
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
      console.error('Non-JSON response from Flutterwave:', text);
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
    console.error('Flutterwave payment verification error:', error);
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
      throw new Error(data.message || 'Payment verification failed');
    }
  } catch (error) {
    console.error('Flutterwave payment verification error:', error);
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
        // Update payment status to successful
        await updatePaymentStatus(data.tx_ref, 'successful', data.id);
        
        // Update organization subscription
        await handleSuccessfulPayment(data);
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

/**
 * Handle successful payment - activate subscription
 */
const handleSuccessfulPayment = async (transactionData) => {
  try {
    const { meta } = transactionData;
    
    if (meta && meta.organizationId && meta.planId) {
      // Update or create organization subscription
      const { data: existingSub } = await supabase
        .from('organization_subscriptions')
        .select('*')
        .eq('organization_id', meta.organizationId)
        .maybeSingle();

      if (existingSub) {
        // Update existing subscription
        await supabase
          .from('organization_subscriptions')
          .update({
            plan_id: meta.planId,
            status: 'active',
            start_date: new Date(),
            end_date: new Date(new Date().setMonth(new Date().getMonth() + 12)),
            auto_renew: true,
            updated_at: new Date(),
          })
          .eq('organization_id', meta.organizationId);
      } else {
        // Create new subscription
        await supabase
          .from('organization_subscriptions')
          .insert([{
            id: generateId('sub'),
            organization_id: meta.organizationId,
            plan_id: meta.planId,
            status: 'active',
            start_date: new Date(),
            end_date: new Date(new Date().setMonth(new Date().getMonth() + 12)),
            auto_renew: true,
          }]);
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