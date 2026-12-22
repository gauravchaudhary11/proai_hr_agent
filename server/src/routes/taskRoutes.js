import { Router } from 'express';
import { z } from 'zod';
import { TASK_STATUSES, TASK_TYPES } from '../constants.js';
import { createTask, getTasks, updateTask, uploadTasks } from '../controllers/taskController.js';
import { uploadCsv } from '../middleware/upload.js';
import { validateBody, validateId } from '../middleware/validate.js';
import { isValidDay } from '../utils/dates.js';

const router = Router();
router.param('id', validateId);

const dueDate = z.string('Choose a deadline.').refine(isValidDay, 'Choose a valid deadline.');
const newTask = z.object({
  employee: z.string().regex(/^[a-f\d]{24}$/, 'Choose an employee.'),
  type: z.enum(TASK_TYPES, 'Choose a task type.'),
  title: z.string('Enter a task.').trim().min(1, 'Enter a task.').max(120, 'The task is too long.'),
  dueDate
});
const changes = z.object({ status: z.enum(TASK_STATUSES, 'Choose a valid status.').optional(), dueDate: dueDate.optional() })
  .refine((body) => body.status || body.dueDate, 'Nothing to change.');

router.get('/', getTasks);
router.post('/', validateBody(newTask), createTask);
router.post('/import', uploadCsv, uploadTasks);
router.patch('/:id', validateBody(changes), updateTask);

export default router;
