import Employee from '../models/Employee.js';
import Notification from '../models/Notification.js';
import Task from '../models/Task.js';
import { AppError } from '../utils/AppError.js';
import { longDate } from '../utils/dates.js';
import { addHistory } from './historyService.js';
import { emailNotification, getTasksWithOpenReply } from './notificationService.js';
import { approve } from './recommendationService.js';
import { findRecentTeamNote } from './recordService.js';
import { closeRecommendations } from './scanService.js';

// What happens after HR confirms. Every action checks the record again, because it may have changed since the preview.

const describeEmail = (email) => (email.status === 'sent' ? 'Sent in the app and by email' : `Sent in the app. No email: ${email.error}`);

async function sendEmployeeReminder(item, actor, message) {
  const { email } = await approve(item.key, message || item.message, actor);
  return describeEmail(email);
}

async function sendManagerReminder(item, actor, message) {
  const manager = await Employee.findById(item.managerId);
  if (!manager?.active) throw new AppError(409, 'This manager is no longer active.');
  if (await findRecentTeamNote(manager._id)) throw new AppError(409, 'This manager was already reminded in the last 3 days.');
  const same = await Task.countDocuments({ status: { $ne: 'completed' }, $or: item.tasks.map((task) => ({ _id: task.id, dueDate: task.dueDate })) });
  if (same !== item.tasks.length) throw new AppError(409, 'The tasks changed since the preview. Run the command again.');

  const notification = await Notification.create({
    kind: 'team', recommendation: item.key, employee: manager._id, deadline: item.deadline,
    title: `Team follow-up: ${item.detail}`, body: message || item.message
  });
  const email = await emailNotification(notification, manager);
  await addHistory(actor, 'Manager reminded', `${manager.name}: ${item.detail}. Email ${email.status === 'off' ? 'not sent' : email.status}`);
  return describeEmail(email);
}

async function sendEscalation(item, actor, message) {
  // A reply that arrived after the preview goes to HR first.
  if (await Notification.exists({ _id: { $in: item.reminderIds }, 'reply.kind': { $in: ['done', 'help'] } })) {
    throw new AppError(409, 'An employee replied since the preview. Run the command again.');
  }
  return sendManagerReminder(item, actor, message);
}

async function reschedule(item, actor) {
  if ((await getTasksWithOpenReply()).has(String(item.key))) throw new AppError(409, 'The employee replied about this task. Answer the reply first.');
  // Matches only if nobody changed the task since the preview.
  const task = await Task.findOneAndUpdate({ _id: item.key, dueDate: item.from, status: { $ne: 'completed' } }, { dueDate: item.to });
  if (!task) throw new AppError(409, 'This task was completed or changed since the preview.');
  await closeRecommendations({ task: task._id }, 'The task was rescheduled');
  await addHistory(actor, 'Task rescheduled', `${item.title}: from ${item.from} to ${item.to}`);
  return `New deadline ${longDate(item.to)}`;
}

export const ACTIONS = {
  employee_reminders: sendEmployeeReminder,
  manager_reminders: sendManagerReminder,
  escalations: sendEscalation,
  reschedule
};
