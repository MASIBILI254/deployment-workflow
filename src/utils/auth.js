import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';

export const generateToken = (user) => {
  console.log('TOKEN INPUT:', user);
  const payload = {
    id: user.id,
    role: user.role,
    organizationId: user.organizationId,
  };
  console.log('PAYLOAD BEING SIGNED:', payload);
  const token = jwt.sign(
     payload,
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRE || '1d',
    }
  );
  console.log('DECODED RIGHT AFTER SIGN:', jwt.decode(token));

  return token;
};

export const hashPassword = async (password) => {
  return bcrypt.hash(password, 10);
};

export const comparePassword = async (password, hash) => {
  return bcrypt.compare(password, hash);
};

export const generateId = (prefix) => {
  return `${prefix}_${uuidv4().replace(/-/g, '').substring(0, 12)}`;
};
