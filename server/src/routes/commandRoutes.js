import { Router } from 'express';
import { z } from 'zod';
import { cancelCommand, confirmCommand, createCommand, listCommands } from '../controllers/commandController.js';
import { commandLimiter } from '../middleware/rateLimiter.js';
import { validateBody, validateId } from '../middleware/validate.js';

const router = Router();
router.param('id', validateId);

const command = z.object({ text: z.string('Write a command.').trim().min(3, 'Write a command.').max(300, 'The command is too long.') });
const item = z.object({
  key: z.string().regex(/^[a-f\d]{24}$/),
  message: z.string().trim().min(1, 'A message is empty.').max(2000, 'A message is too long.').optional()
});
const confirmation = z.object({ items: z.array(item).min(1, 'Choose at least one action.').max(20) })
  .refine(({ items }) => new Set(items.map((i) => i.key)).size === items.length, 'An action is selected twice.');

router.get('/', listCommands);
router.post('/', commandLimiter, validateBody(command), createCommand);
router.post('/:id/confirm', validateBody(confirmation), confirmCommand);
router.post('/:id/cancel', cancelCommand);

export default router;
