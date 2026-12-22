import Recommendation from '../models/Recommendation.js';
import { AppError } from '../utils/AppError.js';
import { today } from '../utils/dates.js';
import { addHistory } from './historyService.js';
import { createNotification, emailNotification, getTasksWithOpenReply, resendEmail } from './notificationService.js';
import { closeRecommendations } from './scanService.js';

// Changes a recommendation only if it is still pending.
// MongoDB does the check and the update in one step, so two clicks can never both succeed.
async function updatePending(id, changes) {
  const rec = await Recommendation.findOneAndUpdate({ _id: id, status: 'pending' }, changes, { returnDocument: 'after' }).populate('employee');
  if (!rec) throw new AppError(409, 'This recommendation was already handled.');
  return rec;
}

const label = (rec) => `${rec.employee.name}: ${rec.taskTitle}`;

export async function saveMessage(id, message, actor) {
  const rec = await updatePending(id, { message, edited: true });
  await addHistory(actor, 'Reminder edited', label(rec));
  return rec;
}

export async function approve(id, message, actor) {
  const current = await Recommendation.findById(id).populate('task employee');
  if (!current) throw new AppError(404, 'Recommendation not found.');

  // Do not remind someone about work that is already done or moved to another date.
  const { task, employee } = current;
  if (!employee.active) throw new AppError(409, 'This employee is inactive, so no reminder was sent.');
  const taskChanged = !task || task.status === 'completed' || task.dueDate !== current.deadline;
  if (current.status === 'pending' && taskChanged) {
    await closeRecommendations({ _id: id }, 'The task was completed or rescheduled');
    throw new AppError(409, 'This task was completed or rescheduled, so no reminder was sent.');
  }

  if (current.status === 'pending' && (await getTasksWithOpenReply()).has(String(task._id))) {
    throw new AppError(409, 'The employee already replied about this task. Handle the reply first.');
  }

  // The deadline passed after Gemini wrote "is due on", and no scan has replaced the draft yet.
  const isOldDraft = message === current.aiMessage && current.daysOverdue === 0 && current.deadline < today();
  if (current.status === 'pending' && isOldDraft) {
    throw new AppError(409, 'The deadline has passed since this draft was written. Edit the reminder or run a new scan.');
  }

  const rec = await updatePending(id, {
    $set: { status: 'approved', message, edited: current.edited || message !== current.aiMessage, decidedBy: actor, decidedAt: new Date() },
    $unset: { openKey: 1 }
  });
  let notification;
  try {
    notification = await createNotification(rec);
  } catch (err) {
    // No notification means nothing was sent, so give the item back to HR.
    await Recommendation.updateOne({ _id: id }, { $set: { status: 'pending', openKey: String(task._id) }, $unset: { decidedBy: 1, decidedAt: 1 } });
    throw err;
  }
  // The reminder is already in the app, so a failed email does not undo the approval. HR can send it again.
  const email = await emailNotification(notification, rec.employee);
  await addHistory(actor, 'Reminder approved', `${label(rec)}. In-app notification created, email ${email.status === 'off' ? 'not sent' : email.status}`);
  return { item: rec, email };
}

export async function sendEmailAgain(id, actor) {
  const email = await resendEmail(id);
  const rec = await Recommendation.findById(id).populate('employee');
  await addHistory(actor, 'Email sent again', `${label(rec)}. Result: ${email.status}`);
  return email;
}

export async function dismiss(id, note, actor) {
  const rec = await updatePending(id, {
    $set: { status: 'dismissed', note, decidedBy: actor, decidedAt: new Date() },
    $unset: { openKey: 1 }
  });
  await addHistory(actor, 'Recommendation dismissed', note ? `${label(rec)}. ${note}` : label(rec));
  return rec;
}
