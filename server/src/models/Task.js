import mongoose from 'mongoose';
import { TASK_STATUSES, TASK_TYPES } from '../constants.js';

const taskSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  title: { type: String, required: true },
  type: { type: String, enum: TASK_TYPES, required: true },
  dueDate: { type: String, required: true }, // YYYY-MM-DD
  status: { type: String, enum: TASK_STATUSES, default: 'pending' },
  source: { type: String, enum: ['sample', 'csv', 'manual'], required: true }
}, { timestamps: true });

// The same employee cannot have the same task twice, so a CSV can be uploaded again safely.
taskSchema.index({ employee: 1, type: 1, title: 1 }, { unique: true });

export default mongoose.model('Task', taskSchema);
