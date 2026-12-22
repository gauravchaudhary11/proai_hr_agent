import { Router } from 'express';
import { getMyNotifications, markAsRead } from '../controllers/notificationController.js';
import { validateId } from '../middleware/validate.js';

const router = Router();
router.param('id', validateId);

router.get('/', getMyNotifications);
router.post('/:id/read', markAsRead);

export default router;
