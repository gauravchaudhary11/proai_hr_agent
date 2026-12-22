import mongoose from 'mongoose';

const recommendationSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  task: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', required: true },

  // Found by our rules
  issue: { type: String, required: true },
  taskTitle: { type: String, required: true },
  deadline: { type: String, required: true },
  daysOverdue: { type: Number, required: true },
  priority: { type: String, enum: ['high', 'medium', 'low'], required: true },
  reminderNumber: { type: Number, default: 1 },

  // Written by Gemini
  aiStatus: { type: String, enum: ['waiting', 'done', 'failed'], default: 'waiting' },
  aiError: String,
  reason: String,
  recommendedAction: String,
  aiMessage: String,

  // Decided by HR
  message: { type: String, default: '' },
  edited: { type: Boolean, default: false },
  status: { type: String, enum: ['pending', 'approved', 'dismissed', 'closed'], default: 'pending' },
  decidedBy: String,
  decidedAt: Date,
  note: String,

  // Has the task id only while status is pending. Being unique, it allows one open recommendation per task.
  openKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });

export default mongoose.model('Recommendation', recommendationSchema);
