import Notification from '../models/Notification.js';
import Task from '../models/Task.js';
import { AppError } from '../utils/AppError.js';
import { config } from '../config.js';
import { sendEmail } from './emailService.js';
import { addHistory } from './historyService.js';
import { closeRecommendations } from './scanService.js';

const withTask = { path: 'recommendation', select: 'task', populate: { path: 'task', select: 'title status dueDate' } };
const taskOf = (notification) => notification.recommendation?.task;
const isOpen = (task) => Boolean(task) && task.status !== 'completed';

// The employee answers a reminder: "done" or "help". This never changes the task, because HR confirms it.
export async function saveReply(id, employee, { kind, note }) {
  const notification = await Notification.findOne({ _id: id, employee: employee._id }).populate(withTask);
  if (!notification) throw new AppError(404, 'Notification not found.');
  if (!isOpen(taskOf(notification))) throw new AppError(409, 'This task is already completed.');

  // Check and save in one step, so a double click cannot save the same reply twice.
  const saved = await Notification.findOneAndUpdate(
    { _id: id, $nor: [{ 'reply.open': true, 'reply.kind': kind }] },
    { reply: { kind, note, at: new Date(), open: true }, readAt: notification.readAt || new Date() },
    { returnDocument: 'after' }
  );
  if (!saved) throw new AppError(409, 'HR already has this reply.');

  const text = kind === 'done' ? 'Says it is done' : 'Needs help';
  await addHistory(employee.name, 'Employee replied', `${taskOf(notification).title}: ${text}${note ? `. "${note}"` : ''}`);
  return saved;
}

// Replies that wait for HR.
export async function getOpenReplies() {
  const notifications = await Notification.find({ 'reply.open': true }).sort('reply.at').populate(['employee', withTask]);
  return notifications.filter((item) => item.employee.active && isOpen(taskOf(item)));
}

// HR agrees that the work is done.
export async function confirmDone(id, actor) {
  const reply = await closeReply({ _id: id, 'reply.kind': 'done' }, {});
  const task = await Task.findByIdAndUpdate(taskOf(reply)._id, { status: 'completed' }, { returnDocument: 'after' });
  await closeRecommendations({ task: task._id }, 'The task was completed');
  await addHistory(actor, 'Task confirmed as done', `${reply.employee.name}: ${task.title}`);
}

// HR answers a question, or explains why the task is not done yet.
export async function answerReply(id, answer, actor) {
  const reply = await closeReply({ _id: id }, { 'reply.answer': answer, 'reply.answeredBy': actor, 'reply.answeredAt': new Date() });
  const { employee } = reply;
  await addHistory(actor, 'Reply answered', `${employee.name}: ${taskOf(reply).title}. "${answer}"`);
  return sendEmail({
    to: employee.email,
    name: employee.name,
    subject: `HR answered: ${taskOf(reply).title}`,
    text: `Hi ${employee.name.split(' ')[0]},\n\n${answer}\n\nHR Team\n\nOpen PeoplePilot: ${config.appUrl}`
  });
}

async function closeReply(filter, changes) {
  const reply = await Notification.findOneAndUpdate(
    { ...filter, 'reply.open': true }, { 'reply.open': false, ...changes }, { returnDocument: 'after' }
  ).populate(['employee', withTask]);
  if (!reply) throw new AppError(409, 'This reply was changed or already handled.');
  return reply;
}
