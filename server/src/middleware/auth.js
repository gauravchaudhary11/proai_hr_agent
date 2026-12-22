import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';

export function createToken(user) {
  return jwt.sign({ id: user._id, version: user.tokenVersion }, config.jwtSecret, { expiresIn: '8h' });
}

export async function requireAuth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new AppError(401, 'Please sign in.');
  }
  // The role and the active flag come from the database, not from the token.
  const user = await User.findById(payload.id).populate('employee');
  const isValid = user?.employee.active && user.tokenVersion === payload.version;
  if (!isValid) throw new AppError(401, 'Please sign in.');
  req.user = user;
  next();
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) throw new AppError(403, 'You do not have permission to do this.');
    next();
  };
}
