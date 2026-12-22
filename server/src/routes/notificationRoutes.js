import { Router } from 'express';
import { z } from 'zod';
import { getMyNotifications, markAsRead, replyToReminder } from '../controllers/notificationController.js';
import { validateBody, validateId } from '../middleware/validate.js';

const router = Router();
router.param('id', validateId);

const reply = z.object({
  kind: z.enum(['done', 'help'], 'Choose a reply.'),
  note: z.string().trim().max(300, 'The note is too long.').default('')
}).refine((body) => body.kind === 'done' || body.note, 'Tell HR what you need help with.');

router.get('/', getMyNotifications);
router.post('/:id/read', markAsRead);
router.post('/:id/reply', validateBody(reply), replyToReminder);

export default router;
