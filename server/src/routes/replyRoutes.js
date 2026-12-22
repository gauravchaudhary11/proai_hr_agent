import { Router } from 'express';
import { z } from 'zod';
import { answer, confirm, getReplies } from '../controllers/replyController.js';
import { validateBody, validateId } from '../middleware/validate.js';

const router = Router();
router.param('id', validateId);

const answerBody = z.object({ answer: z.string('Write an answer.').trim().min(1, 'Write an answer.').max(500, 'The answer is too long.') });

router.get('/', getReplies);
router.post('/:id/confirm', confirm);
router.post('/:id/answer', validateBody(answerBody), answer);

export default router;
