import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { createToken } from '../middleware/auth.js';
import User from '../models/User.js';
import { changePassword, sendPasswordReset, setPasswordWithLink } from '../services/accountService.js';
import { isEmailConnected } from '../services/emailService.js';
import { isGeminiConnected } from '../services/geminiService.js';
import { addHistory } from '../services/historyService.js';
import { AppError } from '../utils/AppError.js';

// Compared when the account does not exist, so the answer takes equally long and does not reveal who has an account.
const DUMMY_HASH = bcrypt.hashSync('not a real password', 10);

export async function login(req, res) {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash').populate('employee');
  const isCorrect = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user?.passwordHash || !isCorrect || !user.employee.active) throw new AppError(401, 'Email or password is incorrect.');
  res.json({ token: createToken(user) });
}

export function getMe(req, res) {
  const { _id, email, role, employee } = req.user;
  res.json({
    user: { id: _id, email, role, name: employee.name, employeeId: employee._id },
    aiConfigured: isGeminiConnected(),
    emailConfigured: isEmailConnected(),
    model: config.gemini.model
  });
}

export function forgotPassword(req, res) {
  if (!isEmailConnected()) throw new AppError(503, 'Password emails are not set up. Ask your administrator for a new link.');
  // Not awaited and always the same answer, so nobody can find out which emails have an account.
  sendPasswordReset(req.body.email).catch((err) => console.error('Password reset failed:', err.message));
  res.json({ message: 'If this email has an account, a reset link is on its way.' });
}

export async function setPassword(req, res) {
  const user = await setPasswordWithLink(req.body.token, req.body.password);
  res.json({ email: user.email });
}

export async function updatePassword(req, res) {
  const user = await changePassword(req.user._id, req.body.currentPassword, req.body.password);
  await addHistory(req.user.employee.name, 'Password changed', 'Changed their own password');
  res.json({ token: createToken(user) });
}
