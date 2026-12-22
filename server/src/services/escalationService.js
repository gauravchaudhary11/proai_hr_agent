import { ESCALATE_AFTER_DAYS } from '../constants.js';
import Notification from '../models/Notification.js';
import Recommendation from '../models/Recommendation.js';
import { daysAgo, today } from '../utils/dates.js';
import { findOpenTasks, findRecentTeamNote } from './recordService.js';

// Overdue tasks whose latest reminder is some days old and got no reply. Fixed rules, no AI. Only reads.
export async function findUnanswered(filter = {}) {
  const tasks = (await findOpenTasks(filter)).filter((task) => task.dueDate < today());
  const approved = await Recommendation.find({ task: { $in: tasks.map((task) => task._id) }, status: 'approved' }).select('task').lean();
  const reminders = await Notification.find({ recommendation: { $in: approved.map((rec) => rec._id) }, kind: { $ne: 'team' } }).sort('-createdAt').lean();
  const taskOf = new Map(approved.map((rec) => [String(rec._id), String(rec.task)]));

  return tasks.flatMap((task) => {
    // Only the latest reminder counts. After a new deadline, the old reminder does not count.
    const latest = reminders.find((item) => taskOf.get(String(item.recommendation)) === String(task._id));
    const isUnanswered = latest && !latest.reply?.kind && latest.deadline === task.dueDate && latest.createdAt < daysAgo(ESCALATE_AFTER_DAYS);
    return isUnanswered ? [{ task, reminderId: latest._id, sentAt: latest.createdAt, readAt: latest.readAt }] : [];
  });
}

// The ones HR can escalate now: there is an active manager who was not reminded in the last days.
export async function findReadyToEscalate() {
  const ready = [];
  for (const item of await findUnanswered()) {
    const { manager } = item.task.employee;
    if (manager?.active && !(await findRecentTeamNote(manager._id))) ready.push(item);
  }
  return ready;
}
