import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';
import { getServices, createService, updateService, deleteService,getOrganizationById, getBranches
  ,getServiceByOrgAndBranch, getServiceById
} 
from '../utils/database.js';
import { initializePayment } from '../services/paymentService.js';
import { 
  recordServicePayment, 
  calculateServicePaymentSplit,
  getServicePaymentHistory 
} from '../services/financialService.js';
import { supabase } from '../config/supabase.js';

const router = express.Router();

// Get services for organization
router.get('/get-services', authenticateToken,authorize('super_admin'), async (req, res) => {
  const { organizationId } = req.query;

  const orgId = organizationId || req.user.organizationId;

  if (req.user.organizationId !== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const { data: services, error } = await getServices(orgId);

  if (error) {
      console.error('Error fetching services:', error);
    return res.status(500).json({ error: 'Failed to fetch services' });
  }

  res.json(services || []);
});

// Create service
router.post('/add-service', authenticateToken, authorize('org_admin'), async (req, res) => {
  const { name, description, estimatedTime, category, branchId, price } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Name required' });
  }

  const orgId = req.user.organizationId;
  console.log('Organization ID from token:', orgId);
  if (req.user.organizationId !== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  console.log(req.user.role)
  //check if branchId belongs to the organization
  const { data: branches, error: branchError } = await getBranches(orgId);
  if (branchError) {
    return res.status(500).json({ error: 'Failed to fetch branches' });
  }
  const branchIds = branches.map(branch => branch.id);
  if (!branchIds.includes(branchId)) {
    return res.status(400).json({ error: 'Invalid branch ID for the organization' });
  }

  // Check if organization exists
  const { data: organization, error: orgError } = await getOrganizationById(orgId);
  if (orgError || !organization) {
    return res.status(400).json({ error: 'Invalid organization ID' });
  }
  //return organization details

  const serviceId = generateId('svc');
  const { data: service, error } = await createService({
    id: serviceId,
    name,
    description,
    category,
    organization_id: orgId,
    branch_id: branchId,
    estimated_time: estimatedTime,
    price: price || 0, // Price in NGN - set to 0 if not provided
    currency: 'NGN',
    status: 'active',
    created_at: new Date().toISOString(),
  });

  if (error) {
    return res.status(500).json({ error: 'Failed to create service' });
  }

  res.status(201).json({ 
    service,
    branches: {
      name: branches.find(branch => branch.id === branchId)?.name || 'Unknown Branch'
    }, 
    organization: { name: organization.name },
    pricing: {
      amount: service.price,
      currency: service.currency,
    }
  });
});

// Update service
router.put('/:id', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { id } = req.params;
  const { name, description, estimatedTime, status, price } = req.body;

  const updates = {};
  if (name) updates.name = name;
  if (description) updates.description = description;
  if (estimatedTime) updates.estimated_time = estimatedTime;
  if (status) updates.status = status;
  if (price !== undefined) updates.price = price;

  const { data: service, error } = await updateService(id, updates);

  if (error) {
    return res.status(500).json({ error: 'Failed to update service' });
  }

  res.json(service);
});

// Delete service
router.delete('/:id', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { error } = await deleteService(req.params.id);

  if (error) {
    return res.status(500).json({ error: 'Failed to delete service' });
  }
  res.json({ message: 'Service deleted' });
});
//get service by organization id and branch id
router.get('/get-services-by-org-and-branch', authenticateToken, async (req, res) => {
  const { organizationId, branchId } = req.query;
  const orgId = organizationId;

  if ( !orgId) {
    return res.status(403).json({ error: 'Unauthorized no organization ID provided' });
  }
  const { data: services, error } = await getServiceByOrgAndBranch(orgId, branchId);

  if (error) {
      console.error('Error fetching services:', error);
    return res.status(500).json({ error: 'Failed to fetch services' });
  }
  res.json({ services });
});

// Get service payment history for organization
router.get('/payments/history', authenticateToken, authorize('org_admin', 'super_admin'), async (req, res) => {
  try {
    const organizationId = req.user.organizationId;
    const { startDate, endDate, limit = 50 } = req.query;

    const result = await getServicePaymentHistory(organizationId, {
      status: 'COMPLETED',
      limit: parseInt(limit),
      startDate,
      endDate,
    });

    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }

    res.json(result.data);
  } catch (error) {
    console.error('Get service payment history error:', error);
    res.status(500).json({ error: 'Failed to fetch payment history' });
  }
});

// Initialize service payment
// This endpoint calculates the split and shows preview before processing payment
router.post('/payment-preview', authenticateToken, async (req, res) => {
  try {
    const { serviceId } = req.body;
    const userId = req.user.id;
    const userOrgId = req.user.organizationId;

    if (!serviceId) {
      return res.status(400).json({ error: 'Service ID is required' });
    }

    // Get service details
    const { data: service, error: serviceError } = await getServiceById(serviceId);
    if (serviceError || !service) {
      return res.status(404).json({ error: 'Service not found' });
    }


    // Check if service has a price
    if (!service.price || service.price <= 0) {
      return res.status(400).json({ error: 'Service does not have a price set' });
    }

    // Calculate split
    const split = calculateServicePaymentSplit(service.price);

    res.json({
      service: {
        id: service.id,
        name: service.name,
        description: service.description,
        price: service.price,
        currency: service.currency || 'NGN',
      },
      paymentBreakdown: {
        total: split.total,
        organizationAmount: split.organizationAmount,
        organizationPercentage: 60,
        qatalystAmount: split.qatalystAmount,
        qatalystPercentage: 40,
      },
    });
  } catch (error) {
    console.error('Payment preview error:', error);
    res.status(500).json({ error: 'Failed to generate payment preview' });
  }
});

// Process service payment
// Initiates Flutterwave payment and prepares transaction records
router.post('/pay-for-service', authenticateToken, async (req, res) => {
  try {
    const { serviceId, customerName, customerEmail, customerPhone, organizationId } = req.body;
    const userId = req.user.id;
    const userOrgId = req.user.organizationId;
    const userName = req.user.name;
    const userEmail = req.user.email;

    if (!serviceId) {
      return res.status(400).json({ error: 'Service ID is required' });
    }

    // Get service details
    const { data: service, error: serviceError } = await getServiceById(serviceId);
    if (serviceError || !service) {
      return res.status(404).json({ error: 'Service not found' });
    }


    // Check if service has a price
    if (!service.price || service.price <= 0) {
      return res.status(400).json({ error: 'Service does not have a price set' });
    }

    // Get organization details for payment description
    const { data: organization, error: orgError } = await getOrganizationById(organizationId);
    if (orgError || !organization) {
      return res.status(400).json({ error: 'Organization not found' });
    }

    // Calculate payment split
    const split = calculateServicePaymentSplit(service.price);

    // Initialize Flutterwave payment
    const paymentResult = await initializePayment({
      amount: service.price,
      currency: service.currency || 'NGN',
      email: customerEmail || userEmail,
      name: customerName || userName,
      phone: customerPhone,
      organizationId: organizationId,
      organizationName: organization.name,
      planId: service.id,
      planName: service.name,
      description: `Payment for service: ${service.name} - ${organization.name}`,
      callbackUrl: `${process.env.FRONTEND_URL}/service-payment-callback`,
      paymentType: 'service',
      metadata: {
        serviceId: service.id,
        serviceName: service.name,
        userId,
      },
    });

    if (!paymentResult.success) {
      console.error('Flutterwave payment initialization failed:', paymentResult.error);
      return res.status(500).json({ error: paymentResult.error || 'Failed to initialize payment' });
    }

    res.status(200).json({
      success: true,
      data: {
        paymentLink: paymentResult.data.link,
        txRef: paymentResult.data.txRef,
        flwRef: paymentResult.data.flwRef,
        service: {
          id: service.id,
          name: service.name,
          price: service.price,
        },
        paymentBreakdown: {
          total: split.total,
          organizationAmount: split.organizationAmount,
          qatalystAmount: split.qatalystAmount,
        },
        message: 'Payment link generated successfully. Redirect user to paymentLink to complete payment.',
      },
    });
  } catch (error) {
    console.error('Pay for service error:', error);
    res.status(500).json({ error: 'Failed to process payment' });
  }
});

// Verify and record service payment (called after successful Flutterwave payment)
router.post('/confirm-payment', authenticateToken, async (req, res) => {
  try {
    const { serviceId, txRef, flwRef, customerName, customerEmail } = req.body;
    const userId = req.user.id;
    const userOrgId = req.user.organizationId;

    if (!serviceId || !txRef) {
      return res.status(400).json({ error: 'Service ID and transaction reference are required' });
    }

    // Get service details
    const { data: service, error: serviceError } = await getServiceById(serviceId);
    if (serviceError || !service) {
      return res.status(404).json({ error: 'Service not found' });
    }

    // Record the service payment with split
    const paymentResult = await recordServicePayment({
      userId,
      organizationId: userOrgId,
      serviceId: service.id,
      serviceName: service.name,
      amount: service.price,
      currency: service.currency || 'NGN',
      paymentMethod: 'flutterwave',
      reference: txRef,
      customerName: customerName || req.user.name,
      customerEmail: customerEmail || req.user.email,
    });

    if (!paymentResult.success) {
      console.error('Failed to record service payment:', paymentResult.error);
      return res.status(500).json({ error: 'Failed to record payment' });
    }

    const split = calculateServicePaymentSplit(service.price);

    res.status(200).json({
      success: true,
      data: {
        message: 'Payment recorded successfully',
        service: service.name,
        amount: service.price,
        transactions: {
          master: paymentResult.data.masterTransaction,
          organizationShare: paymentResult.data.organizationShare,
          qatalystShare: paymentResult.data.qatalystShare,
        },
        breakdown: {
          total: split.total,
          organizationAmount: `₦${split.organizationAmount.toLocaleString()}`,
          organizationPercentage: 60,
          qatalystAmount: `₦${split.qatalystAmount.toLocaleString()}`,
          qatalystPercentage: 40,
        },
      },
    });
  } catch (error) {
    console.error('Confirm payment error:', error);
    res.status(500).json({ error: 'Failed to confirm payment' });
  }
});

export default router;
