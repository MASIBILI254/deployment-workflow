import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId } from '../utils/auth.js';
import { getBranches, getBranchById, createBranch, updateBranch,deleteBranch } from '../utils/database.js';


const router = express.Router();

// Get branches for organization
router.get('/organization-branches', authenticateToken, async (req, res) => {
  const { organizationId } = req.query;

  if (!organizationId && req.user.role !== 'super_admin') {
    return res.status(400).json({ error: 'organizationId required' });
  }

  const orgId = organizationId || req.user.organizationId;

  const { data: branches, error } = await getBranches(orgId);

  if (error) {
    console.log('Error fetching branches:', error);
    return res.status(500).json({ error: 'Failed to fetch branches' });
  }

  res.json(branches || []);
});

// Get branch by ID
router.get('/get-branch/:id', authenticateToken, async (req, res) => {
  const { data: branch, error } = await getBranchById(req.params.id);

 if (error) {
  console.error('Error fetching branch:', error);

  return res.status(500).json({
    error: 'Failed to fetch branch'
  });
}

if (!branch) {
  return res.status(404).json({
    error: 'Branch not found'
  });
}

  if (req.user.organizationId !== branch.organization_id && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  res.json(branch);
});

// Create branch
router.post('/add-branch', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { name, location, organizationId,branch_code } = req.body;
  console.log('Creating branch with data:', req.body);
  if (!name || !location||!branch_code) {
    
    return res.status(400).json({ error: 'Name, location, and branch code required' });
  }

  const orgId = organizationId || req.user.organizationId;

  if (req.user.organizationId !== orgId && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const branchId = generateId('br');
  const { data: branch, error } = await createBranch({
    id: branchId,
    name,
    location,
    branch_code,
    organization_id: orgId,
    status: 'active',
    created_at: new Date().toISOString(),
  });

  if (error) {
    return res.status(500).json({ error: 'Failed to create branch' });
  }

  res.status(201).json(branch);
});

// Update branch
router.put('/update-branch/:id', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { id } = req.params;
  const { name, location, status } = req.body;

 const { data: existingBranch, error: fetchError } = await getBranchById(id);

if (fetchError) {
  console.error('Error fetching branch:', fetchError);

  return res.status(500).json({
    error: 'Failed to fetch branch'
  });
}

if (!existingBranch) {
  return res.status(404).json({
    error: 'Branch not found'
  });
}

  if (req.user.organizationId !== existingBranch.organization_id && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const updates = {};
  if (name) updates.name = name;
  if (location) updates.location = location;
  if (status) updates.status = status;

  const { data: branch, error } = await updateBranch(id, updates);

  if (error) {
    return res.status(500).json({ error: 'Failed to update branch' });
  }

  res.json(branch);
});
// Delete branch
router.delete('/delete-branch/:id', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { id } = req.params;
  const { data, error } = await deleteBranch(id);

  if (error) {
    return res.status(500).json({ error: 'Failed to delete branch' });
  }

  res.json({ message: 'Branch deleted successfully' });
});

export default router;
