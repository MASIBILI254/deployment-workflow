import express from 'express';
import bcrypt from 'bcrypt';
import crypto from "node:crypto";
import { authenticateToken, authorize } from '../middleware/auth.js';
import { generateId, hashPassword } from '../utils/auth.js';
import { genertePassword } from '../utils/generatePassword.js';
import { sendEmail } from '../services/emailService.js';
import {
  getStaff, getStaffById, createStaff,
  updateStaff,
  getStaffByEmail,
  getStaffByOrganizationId,
  getStaffByBranchId,
  getStaffBranch,
  getUserBYEmail,
  updateUser,
  getUserByResetTokenHash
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
router.post('/add', authenticateToken, authorize('super_admin', 'org_admin'), async (req, res, next) => {
  const { name, email, role, organizationId, branchId, counterId } = req.body;

  if (!name || !email || !role) {
    return res.status(400).json({ error: 'Name, email, and role required' });
  }

  const { data: existingStaff } = await getStaffByEmail(email);
  if (existingStaff) {
    return res.status(400).json({ error: 'Email already in use' });
  }

  const orgId = req.user.organizationId;

  if (req.user.organizationId !== orgId) {
    return res.status(403).json({ error: 'Unauthorized' });
  }

  try {
    const staffId = generateId('staff');
    const plainPassword = genertePassword();
    const hashedPassword = await bycrpt.hash(plainPassword, 10);
    const loginLink = `${process.env.DASHBOARD_URL}/login`;

    // 1. Save staff FIRST
    const { data: staff, error } = await createStaff({
      id: staffId,
      name,
      email,
      role,
      password_hash: hashedPassword,
      organization_id: orgId,
      branch_id: branchId,
      counter_id: counterId,
      status: 'active',
      created_at: new Date().toISOString(),
    });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    // 2. Send email AFTER saving
    const emailSent = await sendEmail(email, name, plainPassword, null, { loginLink });

    if (!emailSent) {
      // Optional: still return success but warn
      return res.status(201).json({
        staff,
        warning: 'Staff created but email failed to send'
      });
    }
    // 3. Single response here
    return res.status(201).json({
      message: 'Staff created successfully',
      staff
    });

  } catch (error) {
    console.error('Create staff error:', error);
    return next(error); // let errorHandler handle it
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
  if (req.user.organizationId !== orgId) {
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



// Reset Password - Using token from email
router.post('/forget-password', async (req, res) => {
  const { email} = req.body;
//check if email exists in the database
try {
    const { data: staff, error } = await getUserBYEmail(email);

    if (error || !staff) {
      return res.status(404).json({ error: 'User not found' });
    }
    //send 6 digit otp to email
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    //make the otp expire in 10 minutes
    const otpExpiry = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    //store the otp and expiry in the database
    const otpData = {
      otp: otp,
      expiry: otpExpiry
    };
    const { data: updatedUser, error: updateError } = await updateUser(staff.id, otpData);
    if (updateError) {
      console.error('Error storing OTP:', updateError);
      return res.status(500).json({ error: 'Failed to store OTP' });
    }

    const emailSent = await sendEmail(
      email,
      staff.name,
      null,
      'otp',
      { otp }
    );
    return res.json({ message: 'OTP sent to email', emailSent,updatedUser });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reset password' });
  }
});
//verify the otp

router.post("/verify-otp", async (req, res) => {
  const { email, otp } = req.body;

  try {
    // 1. Validate the request
    if (!email || !otp) {
      return res.status(400).json({
        error: "Email and OTP are required",
      });
    }

    // 2. Find the user
    const { data: staff, error } = await getUserBYEmail(email);

    if (error || !staff) {
      return res.status(400).json({
        error: "Invalid or expired OTP",
      });
    }

    // 3. Check that the OTP exists and matches
    if (
      !staff.otp ||
      String(staff.otp) !== String(otp)
    ) {
      return res.status(400).json({
        error: "Invalid or expired OTP",
      });
    }

    // 4. Check OTP expiration
    const otpExpiry = new Date(staff.expiry).getTime();

    if (
      !staff.expiry ||
      !Number.isFinite(otpExpiry) ||
      Date.now() >= otpExpiry
    ) {
      return res.status(400).json({
        error: "Invalid or expired OTP",
      });
    }

    // 5. Generate a cryptographically secure reset token
    const resetToken = crypto
      .randomBytes(32)
      .toString("hex");

    // Store only the SHA-256 hash
    const resetTokenHash = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");

    // Reset token expires in 10 minutes
    const resetTokenExpiry = new Date(
      Date.now() + 10 * 60 * 1000
    ).toISOString();

    // 6. Save token hash and invalidate the OTP
    const { error: updateError } = await updateUser(
      staff.id,
      {
        otp: null,
        expiry: null,
        reset_token_hash: resetTokenHash,
        reset_token_expiry: resetTokenExpiry,
      }
    );

    if (updateError) {
      console.error("Failed to create reset token:", updateError);

      return res.status(500).json({
        
        error: "Could not verify OTP",
      });
    }

    // 7. Return the raw token to the frontend
    return res.status(200).json({
      message: "OTP verified successfully",
      resetToken,
      expiresAt: resetTokenExpiry,
    });

  } catch (error) {
    console.error("OTP verification error:", error);

    return res.status(500).json({
      error: "An error occurred while verifying OTP",
    });
  }
});
// Reset Password - Using token from email

router.post("/reset-password", async (req, res) => {
  const { resetToken, newPassword } = req.body;

  try {
    if (!resetToken || !newPassword) {
      return res.status(400).json({
        error: "Reset token and new password are required",
      });
    }

    if (typeof newPassword !== "string" ||
        newPassword.length < 12 ||
        Buffer.byteLength(newPassword, "utf8") > 72) {
      return res.status(400).json({
        error: "Password must be at least 12 characters and at most 72 UTF-8 bytes",
      });
    }

    // Hash the submitted token to find its database record
    const tokenHash = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");

    // Implement this helper using your database client.
    // It must find a record matching tokenHash.
    const { data: staff, error } =
      await getUserByResetTokenHash(tokenHash);

    if (error || !staff || !staff.reset_token_expiry) {
      console.error("Invalid or expired reset token:", error);
      return res.status(400).json({
        error: "Invalid or expired reset token",
      });
    }

    if (
      Date.now() >= new Date(staff.reset_token_expiry).getTime()
    ) {
      return res.status(400).json({
        error: "Invalid or expired reset token",
      });
    }

    // Hash the new password
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    // Save the new password and invalidate the token
    const { error: updateError } = await updateUser(staff.id, {
      password_hash: hashedPassword,
      reset_token_hash: null,
      reset_token_expiry: null,
    });

    if (updateError) {
      console.error("Password update failed:", updateError);

      return res.status(500).json({
        error: "Failed to update password",
      });
    }

    return res.status(200).json({
      message: "Password reset successfully",
    });

  } catch (error) {
    console.error("Password reset error:", error);

    return res.status(500).json({
      error: "An error occurred while resetting the password",
    });
  }
});


// Change Password - For logged in staff
router.post('/change-password', authenticateToken, async (req, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body;

  if (!currentPassword || !newPassword || !confirmPassword) {
    return res.status(400).json({ error: 'All password fields are required' });
  }

  if (newPassword !== confirmPassword) {
    return res.status(400).json({ error: 'New password and confirm password do not match' });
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

    res.json({ message: 'Password changed successfully', updatedStaff });
  } catch (error) {
    console.error('Error changing password:', error);
    res.status(500).json({ error: 'Failed to change password' });
  }
});
// Get staff by branch ID
router.get('/branch/:branchId', authenticateToken, async (req, res) => {
  const { branchId } = req.params;

  try {
    const { data, error } = await getStaffByBranchId(branchId);

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch staff' });
    }

    res.json(data);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch staff' });
  }
});
// Get staff branch details
router.get('/staff-branch/:userId', authenticateToken, async (req, res) => {
  const { userId } = req.params;

  try {
    const { data, error } = await getStaffBranch(userId);
    console.log('Staff branch details:', data);

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch staff branch details' });

    }

    res.json(data);
  } catch (error) {
    console.log('Error fetching staff branch details:', error);
    res.status(500).json({ error: 'Failed to fetch staff branch details' });
  }
});
export default router;
