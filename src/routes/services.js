import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';
import { getServices, createService, updateService, deleteService,getOrganizationById, getBranches} 
from '../utils/database.js';

const router = express.Router();

// Get services for organization
router.get('/', authenticateToken, async (req, res) => {
  const { organizationId } = req.query;

  const orgId = organizationId || req.user.organizationId;

  if (req.user.organizationId !== orgId && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const { data: services, error } = await getServices(orgId);

  if (error) {
    return res.status(500).json({ error: 'Failed to fetch services' });
  }

  res.json(services || []);
});

// Create service
router.post('/add-service', authenticateToken, authorize('org_admin'), async (req, res) => {
  const { name, description, estimatedTime, category,branchId} = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Name required' });
  }

  const orgId =req.user.organizationId;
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
    estimated_time: estimatedTime,
    status: 'active',
    created_at: new Date().toISOString(),
  });

  if (error) {
    console.error('Error creating service:', error);
    return res.status(500).json({ error: 'Failed to create service' });
  }

  res.status(201).json({ service,branches:{
      id: branchId,
      name: branches.find(branch => branch.id === branchId)?.name || 'Unknown Branch'

  }, organization: { id: organization.id, name: organization.name } });
});

// Update service
router.put('/:id', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { id } = req.params;
  const { name, description, estimatedTime, status } = req.body;

  const updates = {};
  if (name) updates.name = name;
  if (description) updates.description = description;
  if (estimatedTime) updates.estimated_time = estimatedTime;
  if (status) updates.status = status;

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

export default router;
