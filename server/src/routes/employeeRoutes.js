import { Router } from 'express';
import { z } from 'zod';
import { ROLES } from '../constants.js';
import { createEmployee, editEmployee, getEmployees, invite } from '../controllers/employeeController.js';
import { validateBody, validateId } from '../middleware/validate.js';

const router = Router();
router.param('id', validateId);

const text = (label, max) => z.string(`Enter the ${label}.`).trim().min(1, `Enter the ${label}.`).max(max, `The ${label} is too long.`);
const fields = {
  name: text('name', 80),
  department: text('department', 60),
  email: z.email('Enter a valid email.').transform((value) => value.toLowerCase()).optional(),
  manager: z.string().regex(/^([a-f\d]{24}|none)$/, 'Choose a manager.').transform((id) => (id === 'none' ? null : id)).optional(),
  role: z.enum(Object.values(ROLES), 'Choose a valid role.').optional()
};
const newEmployee = z.object({ ...fields, code: text('employee code', 20).transform((code) => code.toUpperCase()) })
  .refine((body) => body.role !== ROLES.HR || body.email, 'An HR user needs an email.');
const changes = z.object({ ...fields, active: z.boolean() }).partial();

router.get('/', getEmployees);
router.post('/', validateBody(newEmployee), createEmployee);
router.patch('/:id', validateBody(changes), editEmployee);
router.post('/:id/invite', validateBody(z.object({ role: fields.role })), invite);

export default router;
