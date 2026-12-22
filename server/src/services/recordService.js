import { CONFLICT, PRIORITIES, RULES, WAIT_DAYS } from '../constants.js';
import Employee from '../models/Employee.js';
import Notification from '../models/Notification.js';
import Task from '../models/Task.js';
import { addDays, daysAgo, daysBetween, today } from '../utils/dates.js';
import { detectIssue } from './detectionService.js';

// Thrown when only HR can say what was meant, for example when two people share a name.
export class Question extends Error {
  isSafe = true;
  constructor(message, options = []) {
    super(message);
    this.options = options;
  }
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Active employees that match the filters.
export async function findPeople({ employeeName, department }) {
  const active = await Employee.find({ active: true }).populate('manager');
  let people = active;
  if (department) {
    people = people.filter((person) => person.department.toLowerCase() === department.toLowerCase());
    if (!people.length) throw new Question(`There is no department called "${department}". Which one did you mean?`, [...new Set(active.map((p) => p.department))].slice(0, 8));
  }
  if (employeeName) {
    const pattern = new RegExp(`(^|\\s)${escape(employeeName.trim())}(\\s|$)`, 'i');
    people = people.filter((person) => pattern.test(person.name));
    if (!people.length) throw new Question(`No active employee called "${employeeName}" was found. Check the name and try again.`);
    if (people.length > 1) throw new Question(`${people.length} employees match "${employeeName}". Who did you mean?`, people.slice(0, 8).map((p) => p.name));
  }
  return people;
}

// One employee by name or employee code. People who left are included.
export async function findPerson(text) {
  const people = await Employee.find().populate('manager');
  const byCode = people.find((person) => person.code.toLowerCase() === text.toLowerCase());
  if (byCode) return byCode;
  const pattern = new RegExp(`(^|\\s)${escape(text)}(\\s|$)`, 'i');
  const found = people.filter((person) => pattern.test(person.name));
  if (!found.length) throw new Question(`No employee called "${text}" was found. Check the name and try again.`);
  if (found.length === 1) return found[0];
  const sameName = new Set(found.map((person) => person.name)).size < found.length;
  throw new Question(`${found.length} employees match "${text}". Who did you mean?`, found.slice(0, 8).map((person) => (sameName ? person.code : person.name)));
}

// Open tasks of active employees, oldest deadline first.
export async function findOpenTasks(filters) {
  const people = await findPeople(filters);
  const tasks = await Task.find({
    status: { $ne: 'completed' }, employee: { $in: people }, ...(filters.type && { type: filters.type })
  }).sort('dueDate').lean();
  for (const task of tasks) task.employee = people.find((person) => person._id.equals(task.employee));
  return tasks;
}

// The same rules as the scan, plus "overdue" for every late task.
export function assess(task) {
  const day = today();
  const issue = detectIssue(task, day);
  return {
    isOverdue: task.dueDate < day,
    daysLeft: daysBetween(day, task.dueDate),
    priority: issue?.priority ?? 'low',
    issue: issue?.issue ?? RULES[task.type].issue
  };
}

export const byPriority = (a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || a.dueDate.localeCompare(b.dueDate);

// People with an upcoming deadline that is close to another open one. Overdue work also needs time now, so it counts as today.
export function findConflicts(tasks) {
  const day = today();
  const conflicts = [];
  for (const id of new Set(tasks.map((task) => String(task.employee._id)))) {
    const own = tasks
      .filter((task) => String(task.employee._id) === id && task.dueDate <= addDays(day, CONFLICT.lookAhead))
      .map((task) => ({ task, due: task.dueDate < day ? day : task.dueDate }));
    const clashing = own.filter((a) => own.some((b) => a !== b
      && Math.abs(daysBetween(a.due, b.due)) <= CONFLICT.daysApart
      && (a.task.dueDate >= day || b.task.dueDate >= day)));
    if (clashing.length) conflicts.push({ employee: clashing[0].task.employee, tasks: clashing.map((item) => item.task) });
  }
  return conflicts;
}

// A manager is not reminded again during the same cooldown as employees.
export function findRecentTeamNote(managerId) {
  return Notification.findOne({ employee: managerId, kind: 'team', createdAt: { $gt: daysAgo(WAIT_DAYS.approved) } });
}
