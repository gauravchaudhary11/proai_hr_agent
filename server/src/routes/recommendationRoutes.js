import { Router } from 'express';
import { z } from 'zod';
import {
  approveRecommendation, dismissRecommendation, getHandled, getPending, resendReminderEmail, updateMessage
} from '../controllers/recommendationController.js';
import { validateBody, validateId } from '../middleware/validate.js';

const router = Router();
router.param('id', validateId);

const messageSchema = z.object({
  message: z.string('Write a reminder first.').trim().min(1, 'Write a reminder first.').max(2000, 'The reminder is too long.')
});
const noteSchema = z.object({ note: z.string().trim().max(200, 'The note is too long.').optional() });

router.get('/', getPending);
router.get('/handled', getHandled);
router.patch('/:id', validateBody(messageSchema), updateMessage);
router.post('/:id/approve', validateBody(messageSchema), approveRecommendation);
router.post('/:id/email', resendReminderEmail);
router.post('/:id/dismiss', validateBody(noteSchema), dismissRecommendation);

export default router;
