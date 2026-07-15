import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { initializePayment, verifyPaymentByRef, updatePaymentStatus, getPaymentByRef } from '../services/paymentService.js';
import { getCreditBalance, getCreditHistory, grantCredits } from '../services/financialService.js';

const router = express.Router();

const creditPackages = [
  { id: 'pack_100', credits: 100, amount: 5000, currency: 'NGN', description: '100 queue credits' },
  { id: 'pack_250', credits: 250, amount: 11500, currency: 'NGN', description: '250 queue credits' },
  { id: 'pack_500', credits: 500, amount: 21000, currency: 'NGN', description: '500 queue credits' },
];

router.get('/', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const result = await getCreditBalance(userId);

  if (!result.success) {
    return res.status(500).json({ error: result.error });
  }

  return res.json(result.data);
});

router.get('/history', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { type, status, limit = 50 } = req.query;
    const result = await getCreditHistory(userId, { type, status, limit: parseInt(limit, 10) });

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    return res.json(result.data);
  } catch (error) {
    console.error('Get credit history error:', error);
    return res.status(500).json({ error: 'Failed to fetch credit history' });
  }
});

router.get('/packages', authenticateToken, async (req, res) => {
  return res.json({ packages: creditPackages });
});

router.post('/purchase', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { packageId, amount, currency = 'NGN', description } = req.body;

    let selectedPackage = null;

    if (packageId) {
      selectedPackage = creditPackages.find((pkg) => pkg.id === packageId);
      if (!selectedPackage) {
        return res.status(400).json({ error: 'Invalid credit package ID' });
      }
    }

    const purchaseAmount = selectedPackage ? selectedPackage.amount : Number(amount ?? 0);
    const purchaseCredits = selectedPackage ? selectedPackage.credits : Number(req.body.credits ?? 0);

    if (!purchaseAmount || purchaseAmount <= 0) {
      return res.status(400).json({ error: 'Valid purchase amount is required' });
    }

    if (!purchaseCredits || purchaseCredits <= 0) {
      return res.status(400).json({ error: 'Valid credit quantity is required' });
    }

    const user = req.user;
    const paymentResult = await initializePayment({
      amount: purchaseAmount,
      currency,
      email: user.email,
      name: user.name || 'Qatalyst User',
      phone: user.phone || '',
      organizationId: user.organizationId,
      organizationName: user.organizationName || null,
      planId: packageId || null,
      planName: selectedPackage?.description || 'Credit Purchase',
      description: description || `Purchase ${purchaseCredits} credits`,
      callbackUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/credits/payment-callback`,
      paymentType: 'credit_purchase',
      metadata: {
        userId,
        packageId: selectedPackage?.id,
        credits: purchaseCredits,
        description: description || `Purchase ${purchaseCredits} credits`,
      },
    });

    if (!paymentResult.success) {
      return res.status(500).json({ error: paymentResult.error });
    }

    return res.json({
      success: true,
      paymentLink: paymentResult.data.link,
      txRef: paymentResult.data.txRef,
      package: selectedPackage,
      credits: purchaseCredits,
      amount: purchaseAmount,
      currency,
    });
  } catch (error) {
    console.error('Credit purchase error:', error);
    return res.status(500).json({ error: 'Failed to initiate credit purchase' });
  }
});

router.post('/verify', authenticateToken, async (req, res) => {
  try {
    const { txRef } = req.body;

    if (!txRef) {
      return res.status(400).json({ error: 'Transaction reference is required' });
    }

    const verificationResult = await verifyPaymentByRef(txRef);
    if (!verificationResult.success) {
      return res.status(400).json({ error: verificationResult.error });
    }

    const transaction = verificationResult.data;
    if (transaction.status !== 'successful') {
      await updatePaymentStatus(txRef, 'failed');
      return res.status(400).json({ error: 'Payment not successful', status: transaction.status });
    }

    await updatePaymentStatus(txRef, 'successful', transaction.flwRef);

    const paymentRecordResult = await getPaymentByRef(txRef);
    if (!paymentRecordResult.success || !paymentRecordResult.data) {
      return res.status(404).json({ error: 'Payment record not found' });
    }

    const paymentRecord = paymentRecordResult.data;
    if (paymentRecord.payment_type !== 'credit_purchase') {
      return res.status(400).json({ error: 'Payment is not a credit purchase' });
    }

    const credits = Number(paymentRecord.metadata?.credits || 0);
    if (!credits || credits <= 0) {
      return res.status(400).json({ error: 'Credit quantity metadata missing from payment record' });
    }

    const grantResult = await grantCredits(paymentRecord.user_id, credits, 'CREDIT_PURCHASE', `Credits purchased via Flutterwave`, {
      paymentId: paymentRecord.id,
      txRef,
    });

    if (!grantResult.success) {
      return res.status(500).json({ error: grantResult.error });
    }

    return res.json({ success: true, balance: grantResult.balance, creditsGranted: credits });
  } catch (error) {
    console.error('Credit verify error:', error);
    return res.status(500).json({ error: 'Failed to verify credit purchase' });
  }
});

router.get('/organization', authenticateToken, authorize('org_admin', 'super_admin'), async (req, res) => {
  try {
    const organizationId = req.user.organizationId;

    const { data: creditAccounts, error } = await supabase
      .from('wallets')
      .select('*, users!inner(email, name)')
      .eq('organization_id', organizationId);

    if (error) {
      throw error;
    }

    const totalBalance = creditAccounts?.reduce((sum, account) => sum + account.balance, 0) || 0;

    return res.json({ creditAccounts: creditAccounts || [], totalBalance, count: creditAccounts?.length || 0 });
  } catch (error) {
    console.error('Get organization credits error:', error);
    return res.status(500).json({ error: 'Failed to get organization credits' });
  }
});

export default router;
