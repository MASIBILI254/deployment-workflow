import express from 'express';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { authenticateToken, authorize } from '../middleware/auth.js';
import { getUserById, updateUser,createUser } from '../utils/database.js';
import { supabaseService } from '../config/supabase.js';

const router = express.Router();
const avatarBucket = 'profile-pictures';
const avatarMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const uploadAvatar = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    if (!avatarMimeTypes.has(file.mimetype)) {
      return callback(new Error('Avatar must be a JPEG, PNG, or WebP image'));
    }

    callback(null, true);
  },
}).single('avatar');

const parseAvatarUpload = (req, res, next) => {
  uploadAvatar(req, res, (error) => {
    if (error) {
      const status = error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE'
        ? 413
        : 400;
      return res.status(status).json({ error: error.message });
    }

    next();
  });
};

const getAvatarFormat = (buffer) => {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer.toString('ascii', 1, 4) === 'PNG' &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { extension: 'png', mimeType: 'image/png' };
  }

  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: 'jpg', mimeType: 'image/jpeg' };
  }

  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { extension: 'webp', mimeType: 'image/webp' };
  }

  return null;
};

const removeUploadedAvatar = async (path) => {
  try {
    const { error } = await supabaseService.storage.from(avatarBucket).remove([path]);
    if (error) {
      console.error('Failed to remove unlinked profile picture:', error);
    }
  } catch (error) {
    console.error('Failed to remove unlinked profile picture:', error);
  }
};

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

// Upload and save the current user's profile picture
router.post('/me/avatar', authenticateToken, parseAvatarUpload, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Avatar image is required' });
  }

  const imageFormat = getAvatarFormat(req.file.buffer);
  if (!imageFormat || imageFormat.mimeType !== req.file.mimetype) {
    return res.status(400).json({ error: 'Avatar must be a valid JPEG, PNG, or WebP image' });
  }

  const path = `${req.user.id}/${randomUUID()}.${imageFormat.extension}`;
  let uploaded = false;

  try {
    const { error: uploadError } = await supabaseService.storage
      .from(avatarBucket)
      .upload(path, req.file.buffer, {
        contentType: imageFormat.mimeType,
        upsert: false,
      });

    if (uploadError) {
      console.error('Failed to upload profile picture:', uploadError);
      return res.status(500).json({ error: 'Failed to upload profile picture' });
    }
    uploaded = true;

    const { data } = supabaseService.storage.from(avatarBucket).getPublicUrl(path);
    const avatarUrl = data.publicUrl;
    const { data: user, error: updateError } = await updateUser(req.user.id, { avatar: avatarUrl });

    if (updateError || !user) {
      await removeUploadedAvatar(path);

      if (updateError) {
        console.error('Failed to save profile picture URL:', updateError);
        return res.status(500).json({ error: 'Failed to save profile picture' });
      }

      return res.status(404).json({ error: 'User not found' });
    }

    res.json(avatarUrl);
  } catch (error) {
    console.error('Failed to upload profile picture:', error);
    if (uploaded) {
      await removeUploadedAvatar(path);
    }
    res.status(500).json({ error: 'Failed to upload profile picture' });
  }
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
    avatar: user.avatar,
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
