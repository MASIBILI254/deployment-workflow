import express from 'express';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { getUserById, updateUser, getStaff } from '../utils/database.js';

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
    console.log('Error updating user:', error);
    return res.status(500).json({ error: 'Failed to update user' });
  }

  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }

  res.json({message: 'User updated successfully'});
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

export default router;
