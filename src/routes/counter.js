import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import {createCounter,getBranches,getCounterByName,getServiceById,
  getCountersByOrgAndBranch} from '../utils/database.js';
import { generateId } from '../utils/auth.js';
const router = express.Router();
//create counter
router.post('/add-counter', authenticateToken, authorize('org_admin'), async (req, res) => {
  const { name,code,serviceId,branchId,organizationId } = req.body;
    if (!name && !branchId) {
      return res.status(400).json({ error: 'Counter name  and branch ID are required' });
    }
    //check if name already exists
    const { data: existingCounter, error: existingCounterError } = await getCounterByName(name, branchId);
    if (existingCounterError) {
      console.error('Error checking existing counter:', existingCounterError);
      return res.status(500).json({ error: 'Failed to check existing counters' });
    }
    if (existingCounter) {
      return res.status(400).json({ error: 'Counter with this name already exists for the specified branch' });
    }

    if(req.user.organizationId !== organizationId){
      return res.status(403).json({ error: 'Unauthorized' });
    }
    //check if branchId belongs to the organization
    const { data: branches, error: branchError } = await getBranches(organizationId);
    if (branchError) {
      return res.status(500).json({ error: 'Failed to fetch branches' });
    }
    const branchIds = branches.map(branch => branch.id);
    if (!branchIds.includes(branchId)) {
      return res.status(400).json({ error: 'Invalid branch ID for the organization' });
    }
    //check if serviceId belongs to the branch
    const { data: service, error: serviceError } = await getServiceById(serviceId);
    if (serviceError) {
      return res.status(500).json({ error: 'Failed to fetch service' });
    }
    if(!service || service.branch_id !== branchId){
      return res.status(400).json({ error: 'Invalid service ID for the branch' });
    }
    const counterId = generateId('ctr');
    const { data: counter, error } = await createCounter({ 
        id: counterId, 
        name, 
        code,
        service_id: serviceId,
        organization_id: organizationId,
         branch_id: branchId,
         status: 'active', 
         created_at: new Date().toISOString()
     });

    if (error) {
         console.error('Error creating counter:', error);
      return res.status(500).json({ error: 'Failed to create counter' });
    }

    res.status(201).json({ counter });
  });
//get counters by organization id and branch id
router.get('/get-counters', authenticateToken, async (req, res) => {
  const { organizationId, branchId } = req.query;
  const orgId = organizationId || req.user.organizationId;
  if (req.user.organizationId !== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
//check if branchId belongs to the organization
    const { data: branches, error: branchError } = await getBranches(orgId);
    if (branchError) {
      return res.status(500).json({ error: 'Failed to fetch branches' });
    }
    const branchIds = branches.map(branch => branch.id);
    if (!branchIds.includes(branchId)) {
      return res.status(400).json({ error: 'Invalid branch ID for the organization' });
    }
  const { data: counters, error } = await getCountersByOrgAndBranch(orgId, branchId);
  if (error) {
    console.error('Error fetching counters:', error);
    return res.status(500).json({ error: 'Failed to fetch counters' });
  }
  res.json({ counters: counters || [] });
});
export default router;