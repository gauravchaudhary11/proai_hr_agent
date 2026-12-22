import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { TASK_STATUSES, TASK_TYPES } from '../constants.js';
import Employee from '../models/Employee.js';
import Task from '../models/Task.js';
import { AppError } from '../utils/AppError.js';
import { isValidDay } from '../utils/dates.js';

const MAX_ROWS = 500;
const COLUMNS = ['employee_code', 'employee_name', 'department', 'task_title', 'task_type', 'due_date', 'status'];

const requiredText = (name, max) => z.string().min(1, `${name} is empty`).max(max, `${name} is too long`);
// Accepts "In Progress" as well as "in_progress".
const oneOf = (name, values) => z.string().transform((value) => value.toLowerCase().replace(/[\s-]+/g, '_'))
  .refine((value) => values.includes(value), `${name} must be one of: ${values.join(', ')}`);

const rowSchema = z.object({
  employee_code: requiredText('employee_code', 20).transform((code) => code.toUpperCase()),
  employee_name: requiredText('employee_name', 80),
  department: requiredText('department', 60),
  task_title: requiredText('task_title', 120),
  task_type: oneOf('task_type', TASK_TYPES),
  due_date: z.string().refine(isValidDay, 'due_date must be a real date like 2026-12-31'),
  status: oneOf('status', TASK_STATUSES),
  // Optional column
  employee_email: z.union([z.literal(''), z.email('employee_email is not a valid email')]).optional()
});

export async function importTasks(fileBuffer) {
  const rows = readRows(fileBuffer);
  const result = { added: 0, updated: 0, unchanged: 0, errors: [] };

  for (const { record, info } of rows) {
    const checked = rowSchema.safeParse(record);
    if (!checked.success) {
      result.errors.push({ line: info.lines, message: checked.error.issues[0].message });
      continue;
    }
    try {
      result[await saveRow(checked.data)] += 1;
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      result.errors.push({ line: info.lines, message: err.message });
    }
  }
  return result;
}

function readRows(fileBuffer) {
  let rows;
  try {
    rows = parse(fileBuffer, {
      columns: (header) => header.map((name) => name.trim().toLowerCase()),
      bom: true, trim: true, skip_empty_lines: true, info: true
    });
  } catch {
    throw new AppError(400, 'This file is not a valid CSV.');
  }
  if (!rows.length) throw new AppError(400, 'The CSV has no data rows.');
  if (rows.length > MAX_ROWS) throw new AppError(400, `Upload at most ${MAX_ROWS} rows at a time.`);
  const missing = COLUMNS.filter((name) => !(name in rows[0].record));
  if (missing.length) throw new AppError(400, `Missing columns: ${missing.join(', ')}.`);
  return rows;
}

// Returns 'added', 'updated' or 'unchanged'.
async function saveRow(row) {
  const email = row.employee_email?.toLowerCase();
  if (email && await Employee.exists({ email, code: { $ne: row.employee_code } })) {
    throw new AppError(409, 'employee_email belongs to another employee');
  }
  const employee = await Employee.findOneAndUpdate(
    { code: row.employee_code },
    { name: row.employee_name, department: row.department },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );
  // A CSV can add a missing email, but it never changes one, because the email is also used to sign in.
  if (email && !employee.email) {
    employee.email = email;
    await employee.save();
  }
  const task = await Task.findOne({ employee: employee._id, type: row.task_type, title: row.task_title });
  if (!task) {
    await Task.create({
      employee: employee._id, type: row.task_type, title: row.task_title, dueDate: row.due_date, status: row.status, source: 'csv'
    });
    return 'added';
  }
  if (task.dueDate === row.due_date && task.status === row.status) return 'unchanged';
  task.dueDate = row.due_date;
  task.status = row.status;
  await task.save();
  return 'updated';
}
