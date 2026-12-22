import { rateLimit } from 'express-rate-limit';

// Per account: stops password guessing, whatever address the attacker uses. Successful sign-ins do not count.
export const accountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.path}:${req.body.email.toLowerCase()}`,
  message: { error: { message: 'Too many attempts for this email. Try again in 15 minutes.' } }
});

// Per network address: generous, because a whole office can share one address.
export const addressLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  message: { error: { message: 'Too many attempts. Try again in a few minutes.' } }
});

export const commandLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 15,
  keyGenerator: (req) => String(req.user._id),
  message: { error: { message: 'Too many commands. Please wait a minute.' } }
});

export const scanLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  message: { error: { message: 'Too many scans. Please wait a minute.' } }
});
