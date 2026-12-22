import Notification from '../models/Notification.js';
import { saveReply } from '../services/replyService.js';
import { AppError } from '../utils/AppError.js';

// All functions filter by the signed-in employee, so nobody can open another person's reminders.
export async function getMyNotifications(req, res) {
  const notifications = await Notification.find({ employee: req.user.employee._id }).sort('-createdAt').limit(50)
    .populate({ path: 'recommendation', select: 'task', populate: { path: 'task', select: 'status' } });
  res.json({
    notifications: notifications.map((item) => ({
      ...item.toObject(), recommendation: undefined, taskOpen: item.kind !== 'team' && item.recommendation?.task?.status !== 'completed'
    }))
  });
}

export async function markAsRead(req, res) {
  const notification = await Notification.findOne({ _id: req.params.id, employee: req.user.employee._id });
  if (!notification) throw new AppError(404, 'Notification not found.');
  if (!notification.readAt) {
    notification.readAt = new Date();
    await notification.save();
  }
  res.json({ notification });
}

export async function replyToReminder(req, res) {
  res.json({ notification: await saveReply(req.params.id, req.user.employee, req.body) });
}
