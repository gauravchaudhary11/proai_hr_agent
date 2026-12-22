import mongoose from 'mongoose';

const scanRunSchema = new mongoose.Schema({
  trigger: { type: String, enum: ['manual', 'schedule'], required: true },
  tasksChecked: Number,
  issues: Number,
  created: Number,
  skipped: Number,
  closed: Number,
  aiWritten: Number,
  aiMissing: Number,
  aiError: String
}, { timestamps: true });

export default mongoose.model('ScanRun', scanRunSchema);
