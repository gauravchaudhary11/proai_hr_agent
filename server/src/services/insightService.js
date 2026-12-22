import Notification from '../models/Notification.js';
import Recommendation from '../models/Recommendation.js';
import Task from '../models/Task.js';
import { daysBetween, today } from '../utils/dates.js';
import { findOpenTasks, findPeople } from './recordService.js';

// Numbers about the whole team. Every number is counted here from the records, never by Gemini. Only reads.
export async function loadInsights(filter) {
  const people = await findPeople(filter);
  const [tasks, reminders] = await Promise.all([findOpenTasks(filter), countReminders(people)]);

  const departments = [...Map.groupBy(people, (person) => person.department.toLowerCase())].map(([key, members]) => ({
    name: members[0].department,
    employees: members.length,
    ...measure(tasks.filter((task) => task.employee.department.toLowerCase() === key))
  }));
  const types = [...Map.groupBy(tasks, (task) => task.type)].map(([type, list]) => ({ type, ...measure(list) }));

  return { ...measure(tasks), departments: departments.sort(byDelay), types: types.sort(byDelay), reminders };
}

function measure(tasks) {
  const daysLate = tasks.map((task) => daysBetween(task.dueDate, today())).filter((days) => days > 0);
  const total = daysLate.reduce((sum, days) => sum + days, 0);
  return {
    open: tasks.length,
    overdue: daysLate.length,
    averageDaysLate: daysLate.length ? Math.round((total / daysLate.length) * 10) / 10 : 0
  };
}

const byDelay = (a, b) => b.overdue - a.overdue || b.averageDaysLate - a.averageDaysLate || b.open - a.open;

// "completed" means the task is done now. It does not prove that the reminder was the reason.
async function countReminders(people) {
  const sent = { employee: { $in: people }, kind: { $ne: 'team' } };
  const approved = { employee: { $in: people }, status: 'approved' };
  const remindedTasks = await Recommendation.distinct('task', approved);
  const [total, read, replied, completed, approvedDrafts, editedDrafts] = await Promise.all([
    Notification.countDocuments(sent),
    Notification.countDocuments({ ...sent, readAt: { $ne: null } }),
    Notification.countDocuments({ ...sent, 'reply.kind': { $in: ['done', 'help'] } }),
    Task.countDocuments({ _id: { $in: remindedTasks }, status: 'completed' }),
    Recommendation.countDocuments(approved),
    Recommendation.countDocuments({ ...approved, edited: true })
  ]);
  return { sent: total, read, replied, tasks: remindedTasks.length, completed, approvedDrafts, unedited: approvedDrafts - editedDrafts };
}
