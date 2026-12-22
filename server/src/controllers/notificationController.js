import Notification from '../models/Notification.js';
import { AppError } from '../utils/AppError.js';

// Both functions filter by the signed-in employee, so nobody can open another person's reminders.
export async function getMyNotifications(req, res) {
  const notifications = await Notification.find({ employee: req.user.employee._id }).sort('-createdAt').limit(50);
  res.json({ notifications });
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
