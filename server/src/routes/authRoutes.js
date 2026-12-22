import { Router } from 'express';
import { z } from 'zod';
import { forgotPassword, getMe, login, setPassword, updatePassword } from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { accountLimiter, addressLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';

const router = Router();

const email = z.email('Enter a valid email.');
const password = z.string('Enter your password.').min(1, 'Enter your password.').max(72, 'The password is too long.');
const newPassword = z.string('Choose a password.').min(10, 'Use at least 10 characters.')
  .refine((value) => Buffer.byteLength(value) <= 72, 'The password is too long.');

router.post('/login', addressLimiter, validateBody(z.object({ email, password })), accountLimiter, login);
router.post('/forgot-password', addressLimiter, validateBody(z.object({ email })), accountLimiter, forgotPassword);
router.post('/set-password', addressLimiter, validateBody(z.object({ token: z.string().length(64, 'This link is not complete.'), password: newPassword })), setPassword);
router.post('/change-password', requireAuth, addressLimiter, validateBody(z.object({ currentPassword: password, password: newPassword })), updatePassword);
router.get('/me', requireAuth, getMe);

export default router;
