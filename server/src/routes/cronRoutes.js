import { Router } from 'express';
import { runScheduledScan } from '../controllers/cronController.js';
import { scanLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.post('/scan', scanLimiter, runScheduledScan);

export default router;
