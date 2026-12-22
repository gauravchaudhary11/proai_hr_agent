import { createHash, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { runScan } from '../services/scanService.js';
import { AppError } from '../utils/AppError.js';

const hash = (value) => createHash('sha256').update(value).digest();

// Called by an outside scheduler. A sleeping server cannot start its own timer, but this request wakes it up.
export async function runScheduledScan(req, res) {
  if (!config.cronSecret) throw new AppError(404, 'Route not found.');
  const secret = req.headers.authorization?.replace('Bearer ', '') || '';
  if (!timingSafeEqual(hash(secret), hash(config.cronSecret))) throw new AppError(401, 'Wrong cron secret.');

  const { issues, created, aiWritten, aiMissing } = await runScan('schedule', 'Scheduler');
  res.json({ issues, created, aiWritten, aiMissing });
}
