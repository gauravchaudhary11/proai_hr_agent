import Employee from '../models/Employee.js';
import Task from '../models/Task.js';
import { importTasks } from '../services/csvService.js';
import { addHistory } from '../services/historyService.js';
import { closeRecommendations } from '../services/scanService.js';
import { AppError } from '../utils/AppError.js';

export async function getTasks(req, res) {
  const tasks = await Task.find().populate('employee').sort('dueDate').limit(1000);
  res.json({ tasks });
}

export async function createTask(req, res) {
  const employee = await Employee.findOne({ _id: req.body.employee, active: true });
  if (!employee) throw new AppError(404, 'Employee not found.');
  const { type, title } = req.body;
  if (await Task.exists({ employee: employee._id, type, title })) throw new AppError(409, 'This employee already has this task.');

  const task = await Task.create({ ...req.body, source: 'manual' });
  await addHistory(req.user.employee.name, 'Task added', `${employee.name}: ${title}`);
  res.status(201).json({ task });
}

export async function updateTask(req, res) {
  const task = await Task.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' }).populate('employee');
  if (!task) throw new AppError(404, 'Task not found.');

  if (task.status === 'completed') await closeRecommendations({ task: task._id }, 'The task was completed');
  await addHistory(req.user.employee.name, 'Task updated', `${task.employee.name}: ${task.title} is ${task.status.replace('_', ' ')}, deadline ${task.dueDate}`);
  res.json({ task });
}

export async function uploadTasks(req, res) {
  if (!req.file) throw new AppError(400, 'Choose a CSV file.');
  const result = await importTasks(req.file.buffer);
  await addHistory(req.user.employee.name, 'CSV imported',
    `${result.added} added, ${result.updated} updated, ${result.errors.length} rows with errors`);
  res.status(201).json(result);
}
