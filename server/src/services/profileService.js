import Employee from '../models/Employee.js';
import Notification from '../models/Notification.js';
import Task from '../models/Task.js';
import { today } from '../utils/dates.js';

const MAX_REMINDERS = 5;

// Everything the app stores about one employee. Only reads.
export async function loadProfile(person) {
  const [tasks, reminders, reminderCount, waitingReplies, team] = await Promise.all([
    Task.find({ employee: person._id }).sort('dueDate').lean(),
    Notification.find({ employee: person._id }).sort('-createdAt').limit(MAX_REMINDERS).lean(),
    Notification.countDocuments({ employee: person._id }),
    Notification.countDocuments({ employee: person._id, 'reply.open': true }),
    Employee.find({ manager: person._id, active: true }).sort('name').lean()
  ]);
  const teamOverdue = await Task.find({ employee: { $in: team }, status: { $ne: 'completed' }, dueDate: { $lt: today() } }).lean();

  return {
    open: tasks.filter((task) => task.status !== 'completed').map((task) => ({ ...task, employee: person })),
    completed: tasks.filter((task) => task.status === 'completed').map((task) => ({ task: task.title, type: task.type })),
    reminders: reminders.map((item) => ({
      title: item.title, sentAt: item.createdAt, readAt: item.readAt,
      reply: item.reply?.kind && { kind: item.reply.kind, note: item.reply.note, open: item.reply.open, answer: item.reply.answer }
    })),
    reminderCount,
    waitingReplies,
    team: team.map((member) => ({
      name: member.name, department: member.department,
      overdue: teamOverdue.filter((task) => task.employee.equals(member._id)).length
    }))
  };
}
