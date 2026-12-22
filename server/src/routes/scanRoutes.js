import { Router } from 'express';
import { startScan } from '../controllers/scanController.js';
import { scanLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.post('/', scanLimiter, startScan);

export default router;
