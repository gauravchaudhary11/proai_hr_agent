import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  // "task": a reminder about the person's own task. "team": a note to a manager about the team's tasks.
  kind: { type: String, enum: ['task', 'team'], default: 'task' },
  // What caused it: a recommendation, or for "team" a step of a command.
  // Unique, so one cause can never send two notifications.
  recommendation: { type: mongoose.Schema.Types.ObjectId, ref: 'Recommendation', required: true, unique: true },
  title: { type: String, required: true },
  body: { type: String, required: true },
  deadline: { type: String, required: true },
  readAt: Date,
  // The employee's reply, and HR's answer to it. "open" means HR has not handled it yet.
  reply: {
    kind: { type: String, enum: ['done', 'help'] },
    note: String,
    at: Date,
    open: Boolean,
    answer: String,
    answeredBy: String,
    answeredAt: Date
  },
  emailStatus: { type: String, enum: ['sending', 'sent', 'failed', 'off'], default: 'sending' },
  emailError: String
}, { timestamps: true });

export default mongoose.model('Notification', notificationSchema);
