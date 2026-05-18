import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';
import { 
  getOrCreateWallet, 
  addToWallet, 
  getTransactionHistory,
  getOrganizationRevenue,
  calculateRevenueSplit 
} from '../services/financialService.js';

const router = express.Router();

// Get user's wallet
router.get('/', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    const { data: wallet, error } = await getOrCreateWallet(userId);

    if (error) {
      return res.status(500).json({ error: 'Failed to get wallet' });
    }

    res.json(wallet);
  } catch (error) {
    console.error('Get wallet error:', error);
    res.status(500).json({ error: 'Failed to get wallet' });
  }
});

// Add funds to wallet (via bank transfer)
router.post('/topup', authenticateToken, async (req, res) => {
  try {
    const { amount, source = 'BANK_TRANSFER', description } = req.body;
    const userId = req.user.id;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Valid amount required' });
    }

    // In production, this would verify the bank transfer
    // For now, we'll simulate instant top-up
    const result = await addToWallet(userId, amount, source, description);

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    res.json({
      success: true,
      message: 'Wallet topped up successfully',
      wallet: result.data,
    });
  } catch (error) {
    console.error('Wallet topup error:', error);
    res.status(500).json({ error: 'Failed to top up wallet' });
  }
});

// Get transaction history
router.get('/transactions', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { type, limit = 20 } = req.query;

    const result = await getTransactionHistory(userId, { 
      type, 
      limit: parseInt(limit) 
    });

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    res.json(result.data);
  } catch (error) {
    console.error('Get transactions error:', error);
    res.status(500).json({ error: 'Failed to get transactions' });
  }
});

// Get wallet balance (quick check)
router.get('/balance', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    const { data: wallet, error } = await supabase
      .from('wallets')
      .select('balance, currency')
      .eq('user_id', userId)
      .single();

    if (error) {
      return res.status(404).json({ error: 'Wallet not found' });
    }

    res.json({
      balance: wallet.balance,
      currency: wallet.currency,
    });
  } catch (error) {
    console.error('Get balance error:', error);
    res.status(500).json({ error: 'Failed to get balance' });
  }
});

// Admin: Get organization's wallet (org admin or super admin)
router.get('/organization', authenticateToken, authorize('org_admin', 'super_admin'), async (req, res) => {
  try {
    const organizationId = req.user.organizationId;

    // Get all wallets for organization
    const { data: wallets, error } = await supabase
      .from('wallets')
      .select('*, users!inner(email, name)')
      .eq('organization_id', organizationId);

    if (error) throw error;

    // Calculate totals
    const totalBalance = wallets?.reduce((sum, w) => sum + w.balance, 0) || 0;

    res.json({
      wallets: wallets || [],
      totalBalance,
      count: wallets?.length || 0,
    });
  } catch (error) {
    console.error('Get organization wallets error:', error);
    res.status(500).json({ error: 'Failed to get organization wallets' });
  }
});

export default router;