import { PRIORITIES } from '../constants.js';
import Notification from '../models/Notification.js';
import Recommendation from '../models/Recommendation.js';
import { approve, dismiss, saveMessage, sendEmailAgain } from '../services/recommendationService.js';

export async function getPending(req, res) {
  const items = await Recommendation.find({ status: 'pending' }).populate('employee').sort('deadline');
  items.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));
  res.json({ items });
}

export async function getHandled(req, res) {
  const items = await Recommendation.find({ status: { $ne: 'pending' } }).populate('employee').sort('-decidedAt').limit(200).lean();
  const notifications = await Notification.find({ recommendation: { $in: items.map((item) => item._id) } });

  // Add what happened to the reminder.
  for (const item of items) {
    const notification = notifications.find((n) => n.recommendation.equals(item._id));
    item.readAt = notification?.readAt;
    item.emailStatus = notification?.emailStatus;
    item.emailError = notification?.emailError;
  }
  res.json({ items });
}

export async function updateMessage(req, res) {
  const item = await saveMessage(req.params.id, req.body.message, req.user.employee.name);
  res.json({ item });
}

export async function approveRecommendation(req, res) {
  const result = await approve(req.params.id, req.body.message, req.user.employee.name);
  res.json(result);
}

export async function resendReminderEmail(req, res) {
  const email = await sendEmailAgain(req.params.id, req.user.employee.name);
  res.json({ email });
}

export async function dismissRecommendation(req, res) {
  const item = await dismiss(req.params.id, req.body.note, req.user.employee.name);
  res.json({ item });
}
