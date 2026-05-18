import express from 'express';
import { supabase } from '../config/supabase.js';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { 
  getTransactionHistory, 
  getOrganizationRevenue, 
  getPlatformRevenue,
  calculateRevenueSplit 
} from '../services/financialService.js';

const router = express.Router();

// Get user's transaction history
router.get('/', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { type, status, limit = 50 } = req.query;

    const result = await getTransactionHistory(userId, {
      type,
      status,
      limit: parseInt(limit),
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

// Get transaction by ID
router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;

    const { data: transaction, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !transaction) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    // Check ownership
    if (transaction.user_id !== req.user.id && req.user.role === 'staff') {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    res.json(transaction);
  } catch (error) {
    console.error('Get transaction error:', error);
    res.status(500).json({ error: 'Failed to get transaction' });
  }
});

// Organization revenue (org admin only)
router.get('/organization/revenue', authenticateToken, authorize('org_admin', 'super_admin'), async (req, res) => {
  try {
    const organizationId = req.user.organizationId;
    const { startDate, endDate } = req.query;

    const result = await getOrganizationRevenue(
      organizationId,
      startDate,
      endDate
    );

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    res.json(result.data);
  } catch (error) {
    console.error('Get organization revenue error:', error);
    res.status(500).json({ error: 'Failed to get organization revenue' });
  }
});

// Platform revenue (super admin only)
router.get('/platform/revenue', authenticateToken, authorize('super_admin'), async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    const result = await getPlatformRevenue(startDate, endDate);

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    res.json(result.data);
  } catch (error) {
    console.error('Get platform revenue error:', error);
    res.status(500).json({ error: 'Failed to get platform revenue' });
  }
});

// Revenue split calculator (for testing)
router.get('/split/:amount', authenticateToken, async (req, res) => {
  try {
    const { amount } = req.params;
    const organizationId = req.user.organizationId;

    const split = calculateRevenueSplit(parseFloat(amount), organizationId);

    res.json(split);
  } catch (error) {
    console.error('Calculate split error:', error);
    res.status(500).json({ error: 'Failed to calculate revenue split' });
  }
});

export default router;