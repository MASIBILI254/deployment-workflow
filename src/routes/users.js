import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { getUserById, updateUser,createUser } from '../utils/database.js';

const router = express.Router();

// Get current user
router.get('/me', authenticateToken, async (req, res) => {
  const { data: user, error } = await getUserById(req.user.id);

  if (error || !user) {
    return res.status(404).json({ error: 'User not found' });
  }

  res.json({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    organizationId: user.organization_id,
    organizationName: user.organization_name,
    avatar: user.avatar,
  });
});

// Update user profile
router.put('/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const {fullName,email,role,avatar}=req.body;


  if (req.user.id !== id && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const updates = {};

    if (fullName !== undefined) updates.name = fullName; 
    if (email !== undefined) updates.email = email;
    if (role !== undefined) updates.role = role;
    if (avatar !== undefined) updates.avatar = avatar;

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'No fields provided to update' });
  }

  const { data: user, error } = await updateUser(id, updates);

  if (error) {
    return res.status(500).json({ error: 'Failed to update user' });
  }

  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  res.json({message: 'User updated successfully', user});
});

// Get user by ID
router.get('/:id', authenticateToken, async (req, res) => {
  const { data: user, error } = await getUserById(req.params.id);

  if (error || !user) {
    return res.status(404).json({ error: 'User not found' });
  }

  res.json({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  });
});
//create user
router.post('/', authenticateToken, authorize('super_admin'), async (req, res) => {
 const { email, password, name, role = 'staff', organizationId } = req.body;
  if (!email || !name || !role||!password) {
    return res.status(400).json({ error: 'Email, name, password, and role are required' });
  }

  const { data: user, error } = await createUser({ email, name, role, password, organization_id: organizationId });

  if (error) {
    return res.status(500).json({ error: 'Failed to create user' });
  }

  res.status(201).json(user);
});
export default router;
