import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import Command from '../models/Command.js';
import Employee from '../models/Employee.js';
import History from '../models/History.js';
import Notification from '../models/Notification.js';
import Recommendation from '../models/Recommendation.js';
import ScanRun from '../models/ScanRun.js';
import Task from '../models/Task.js';
import User from '../models/User.js';
import { detectIssue } from '../services/detectionService.js';
import { addDays, daysAgo, longDate, today } from '../utils/dates.js';

// Synthetic people. The .example domain can never receive real email.
const EMPLOYEES = [
  ['EMP101', 'Meera Nair', 'Human Resources'],
  ['EMP102', 'Rohan Gupta', 'Sales'],
  ['EMP103', 'Ishita Sen', 'Customer Success'],
  ['EMP104', 'Kabir Shah', 'Engineering'],
  ['EMP105', 'Ananya Iyer', 'Product'],
  ['EMP106', 'Vikram Joshi', 'Operations'],
  ['EMP107', 'Neha Kulkarni', 'Finance'],
  ['EMP108', 'Farhan Ali', 'Marketing'],
  ['EMP109', 'Aarav Mehta', 'Engineering'],
  ['EMP110', 'Diya Thomas', 'Sales']
];
const USERS = [['meera@hragent.example', 'HR', 'EMP101'], ['rohan@hragent.example', 'EMPLOYEE', 'EMP102'], ['vikram@hragent.example', 'EMPLOYEE', 'EMP106']];
// [employee, manager]
const MANAGERS = [['EMP102', 'EMP106'], ['EMP103', 'EMP106'], ['EMP104', 'EMP101'], ['EMP105', 'EMP101'], ['EMP106', 'EMP101'], ['EMP108', 'EMP106'], ['EMP109', 'EMP104'], ['EMP110', 'EMP106']];

// [employee, type, title, days from today, status]. Dates move with today, so the demo always works.
const TASKS = [
  ['EMP102', 'onboarding', 'Complete new joiner orientation', -9, 'in_progress'],
  ['EMP102', 'document', 'Submit address proof', -4, 'pending'],
  ['EMP102', 'onboarding', 'Set up company laptop', -12, 'completed'],
  ['EMP103', 'onboarding', 'Meet assigned onboarding buddy', 2, 'pending'],
  ['EMP103', 'document', 'Submit education certificates', -8, 'pending'],
  ['EMP104', 'training', 'Information security training', -11, 'pending'],
  ['EMP104', 'performance_review', 'Annual performance review', 12, 'pending'],
  ['EMP105', 'performance_review', 'Mid-year performance review', 2, 'pending'],
  ['EMP105', 'training', 'Data privacy training', 9, 'in_progress'],
  ['EMP106', 'training', 'Workplace safety training', -3, 'in_progress'],
  ['EMP106', 'performance_review', 'Annual performance review', 40, 'pending'],
  ['EMP107', 'document', 'Submit tax declaration proofs', 3, 'pending'],
  ['EMP107', 'training', 'Expense policy training', -20, 'completed'],
  ['EMP108', 'document', 'Submit updated bank details form', 15, 'pending'],
  ['EMP108', 'training', 'Code of conduct training', -1, 'pending'],
  ['EMP109', 'performance_review', 'Probation review', 7, 'pending'],
  ['EMP109', 'training', 'Secure coding training', -30, 'completed'],
  ['EMP110', 'onboarding', 'Complete sales onboarding checklist', 10, 'in_progress']
];

// Reminders that got no reply: [employee, title, sent days ago, read]. They make the escalation visible in a demo.
const OLD_REMINDERS = [
  ['EMP102', 'Complete new joiner orientation', 4, false],
  ['EMP103', 'Submit education certificates', 5, true]
];

export async function seedOldReminders() {
  for (const [code, title, days, isRead] of OLD_REMINDERS) {
    const employee = await Employee.findOne({ code });
    const task = await Task.findOne({ employee: employee._id, title });
    const at = daysAgo(days);
    const message = `Hi ${employee.name.split(' ')[0]},\n\nYour task "${title}" was due on ${longDate(task.dueDate)}. Please complete it or tell HR what is blocking it.\n\nHR Team`;
    const [rec] = await Recommendation.insertMany([{
      employee: employee._id, task: task._id, ...detectIssue(task, addDays(today(), -days)), taskTitle: title,
      aiStatus: 'done', reason: 'Synthetic demo record', recommendedAction: 'Send a reminder', aiMessage: message, message,
      status: 'approved', decidedBy: 'Meera Nair', decidedAt: at, createdAt: at, updatedAt: at
    }], { timestamps: false });
    await Notification.insertMany([{
      employee: employee._id, recommendation: rec._id, title: `Reminder: ${title}`, body: message, deadline: task.dueDate,
      ...(isRead && { readAt: at }), emailStatus: 'off', emailError: 'Synthetic demo record', createdAt: at, updatedAt: at
    }], { timestamps: false });
  }
  return OLD_REMINDERS.length;
}

export async function seed() {
  if (config.demoPassword.length < 8) throw new Error('Set DEMO_PASSWORD (8 or more characters) in server/.env.');
  await Promise.all([Command, Employee, History, Notification, Recommendation, ScanRun, Task, User].map((model) => model.deleteMany({})));
  const employees = await Employee.insertMany(EMPLOYEES.map(([code, name, department]) => ({
    code, name, department, email: `${name.split(' ')[0].toLowerCase()}@hragent.example`
  })));
  const id = Object.fromEntries(employees.map((e) => [e.code, e._id]));
  await Promise.all(MANAGERS.map(([code, manager]) => Employee.updateOne({ _id: id[code] }, { manager: id[manager] })));
  const passwordHash = await bcrypt.hash(config.demoPassword, 10);
  await User.insertMany(USERS.map(([email, role, code]) => ({ email, role, passwordHash, activatedAt: new Date(), employee: id[code] })));
  await Task.insertMany(TASKS.map(([code, type, title, days, status]) => ({
    employee: id[code], type, title, status, dueDate: addDays(today(), days), source: 'sample'
  })));
  return { employees: EMPLOYEES.length, tasks: TASKS.length, users: USERS.map((u) => u[0]) };
}
