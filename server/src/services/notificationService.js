import { config } from '../config.js';
import Employee from '../models/Employee.js';
import Notification from '../models/Notification.js';
import Recommendation from '../models/Recommendation.js';
import { AppError } from '../utils/AppError.js';
import { daysAgo } from '../utils/dates.js';
import { sendEmail } from './emailService.js';

const MINUTE = 60 * 1000;

export function createNotification(rec) {
  return Notification.create({
    employee: rec.employee._id, recommendation: rec._id, title: `Reminder: ${rec.taskTitle}`, body: rec.message, deadline: rec.deadline
  });
}

export async function emailNotification(notification, employee) {
  const result = await sendEmail({
    to: employee.email,
    name: employee.name,
    subject: notification.title,
    text: `${notification.body}\n\nOpen PeoplePilot: ${config.appUrl}`
  });
  notification.emailStatus = result.status;
  notification.emailError = result.error;
  await notification.save();
  return result;
}

export async function resendEmail(recommendationId) {
  // Claiming it first means two clicks cannot send two emails. An old "sending" was interrupted by a restart.
  const notification = await Notification.findOneAndUpdate({
    recommendation: recommendationId,
    $or: [{ emailStatus: { $in: ['failed', 'off'] } }, { emailStatus: 'sending', updatedAt: { $lt: new Date(Date.now() - 2 * MINUTE) } }]
  }, { emailStatus: 'sending' }, { returnDocument: 'after' });
  if (!notification) throw new AppError(409, 'This email was already sent or is being sent.');

  const employee = await Employee.findById(notification.employee);
  if (!employee.active) {
    await Notification.updateOne({ _id: notification._id }, { emailStatus: 'off', emailError: 'The employee is inactive.' });
    throw new AppError(409, 'This employee is inactive, so no email was sent.');
  }
  return emailNotification(notification, employee);
}

// If the server stopped right after an approval, the notification is missing. Every scan finishes that work.
export async function finishApprovals() {
  const approved = await Recommendation.find({
    status: 'approved', decidedAt: { $gt: daysAgo(7), $lt: new Date(Date.now() - MINUTE) }
  }).populate('employee');
  for (const rec of approved) {
    if (await Notification.exists({ recommendation: rec._id })) continue;
    const notification = await createNotification(rec);
    await emailNotification(notification, rec.employee);
  }
}
