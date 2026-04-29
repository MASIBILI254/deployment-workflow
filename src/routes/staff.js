import express from 'express';
import bycrpt from 'bcrypt';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId, hashPassword } from '../utils/auth.js';
import { genertePassword } from '../utils/generatePassword.js';
import { sendEmail } from '../services/emailService.js';
import { getStaff, getStaffById, createStaff, 
  updateStaff,
  getStaffByEmail,
  getStaffByOrganizationId 
} from '../utils/database.js';

const router = express.Router();

// Get staff
router.get('/', authenticateToken, async (req, res) => {
  const { organizationId, branchId, status } = req.query;

  const filters = {};
  
  if (organizationId) {
    filters.organizationId = organizationId;
  } else if (req.user.role !== 'super_admin') {
    filters.organizationId = req.user.organizationId;
  }

  if (branchId) filters.branchId = branchId;
  if (status) filters.status = status;

  const { data: staff, error } = await getStaff(filters);

  if (error) {
    return res.status(500).json({ error: 'Failed to fetch staff' });
  }

  res.json(staff || []);
});

// Get staff by ID
router.get('/:id', authenticateToken, async (req, res) => {
  const { data: staff, error } = await getStaffById(req.params.id);

  if (error || !staff) {
    return res.status(404).json({ error: 'Staff not found' });
  }

  if (req.user.organizationId !== staff.organization_id && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  res.json(staff);
});

// Create staff
router.post('/add', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { name, email, role, organizationId, branchId, counterId } = req.body;

  if (!name || !email || !role) {
    return res.status(400).json({ error: 'Name, email, and role required' });
  }
  //check if email already exists
  const { data: existingStaff } = await getStaffByEmail(email);
  if (existingStaff) {
    return res.status(400).json({ error: 'Email already in use' });
  }


  const orgId = organizationId || req.user.organizationId;

  if (req.user.organizationId !== orgId && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  try {
    const staffId = generateId('staff');
    //plain password generation
    const plainPassword = genertePassword();
    //hashing the password
    const hashedPassword = await bycrpt.hash(plainPassword, 10);
     //send email with credentials
    await sendEmail(email, name, plainPassword);
    //save staff to database
     const { data: staff, error } = await createStaff({
      id: staffId,
      name,
      email,
      role,
      password_hash:hashedPassword,
      organization_id:orgId,
      branch_id:branchId,
      counter_id:counterId,
      status: 'active',
      created_at: new Date().toISOString(),
    });
    if (error) {
      console.error('Error creating staff:', error);
     return res.status(500).json({ error: error.message });
    }
   console.log(plainPassword)
    res.status(201).json(staff);

    
  } catch (error) {
    console.error('Error creating staff:', error);
    return res.status(500).json({ error: 'Failed to create staff' });
    
  }
 
});

// Update staff
router.put('/:id', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res) => {
  const { id } = req.params;
  const { name, role, branchId, status } = req.body;

  const { data: existingStaff } = await getStaffById(id);

  if (!existingStaff) {
    return res.status(404).json({ error: 'Staff not found' });
  }

  if (req.user.organizationId !== existingStaff.organization_id && req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  const updates = {};
  if (name) updates.name = name;
  if (role) updates.role = role;
  if (branchId !== undefined) updates.branch_id = branchId;
  if (status) updates.status = status;

  const { data: staff, error } = await updateStaff(id, updates);

  if (error) {
    return res.status(500).json({ error: 'Failed to update staff' });
  }

  res.json(staff);
});
// get staff by organization id
router.get('/organization/:orgId', authenticateToken, authorize('org_admin'), async (req, res) => {
  const { orgId } = req.params;
  if (req.user.organizationId!== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  const { data: staff, error } = await getStaffByOrganizationId(orgId);

  if (error) {
    return res.status(500).json({ error: 'Failed to fetch staff' });
  }
  //return staff without password hash
  const staffWithoutPassword = staff.map(({ password_hash, ...rest }) => rest);
  res.json(staffWithoutPassword);
});

// Forgot Password - Send reset link to email
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ error: 'Email is required' });
  }

  try {
    // Check if staff exists
    const { data: staff, error } = await getStaffByEmail(email);

    if (error || !staff) {
      return res.json({ message: 'If the email exists, a reset link will be sent' });
    }
    const resetToken = generateId('rst') + Date.now();
    
    const resetLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/staff/reset-password?token=${resetToken}&email=${email}`;

    const emailSent = await sendEmail(
      email,
      staff.name,
      null,
      'password_reset',
      { resetLink }
    );

    if (!emailSent) {
      return res.status(500).json({ error: 'Failed to send reset email' });
    }

    res.json({ message: 'If the email exists, a reset link will be sent' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to process forgot password request' });
  }
});

// Reset Password - Using token from email
router.post('/reset-password', async (req, res) => {
  const { email, newPassword } = req.body;

  if (!email || !newPassword) {
    return res.status(400).json({ error: 'Email and new password are required' });
  }

  try {
    const { data: staff, error } = await getStaffByEmail(email);

    if (error || !staff) {
      return res.status(404).json({ error: 'Staff not found' });
    }
    const hashedPassword = await bycrpt.hash(newPassword, 10);

    // Update the password and set reset_password to true
    const { data: updatedStaff, error: updateError } = await updateStaff(staff.id, {
      password_hash: hashedPassword,
      reset_password: true,
    });

    if (updateError) {
      return res.status(500).json({ error: 'Failed to reset password' });
    }
    res.json({ message: 'Password reset successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

// Change Password - For logged in staff
router.post('/change-password', authenticateToken, async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current password and new password are required' });
  }

  try {
    // Get current staff
    const { data: staff, error } = await getStaffById(req.user.id);

    if (error || !staff) {
      return res.status(404).json({ error: 'Staff not found' });
    }

    // Verify current password
    const isPasswordValid = await bycrpt.compare(currentPassword, staff.password_hash);

    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    // Hash the new password
    const hashedPassword = await bycrpt.hash(newPassword, 10);

    // Update the password
    const { data: updatedStaff, error: updateError } = await updateStaff(req.user.id, {
      password_hash: hashedPassword,
    });

    if (updateError) {
      console.error('Error changing password:', updateError);
      return res.status(500).json({ error: 'Failed to change password' });
    }

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to change password' });
  }
});

export default router;
