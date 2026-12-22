import mongoose from 'mongoose';

// One instruction from HR: what was asked, what really ran, and what HR decided.
const commandSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true },
  status: {
    type: String,
    enum: ['running', 'done', 'waiting', 'executing', 'executed', 'cancelled', 'expired', 'failed'],
    default: 'running'
  },
  events: { type: [mongoose.Schema.Types.Mixed], default: [] }, // the activity timeline
  cards: { type: [mongoose.Schema.Types.Mixed], default: [] }, // records found
  summary: String, // written by Gemini
  plan: mongoose.Schema.Types.Mixed, // the preview. Only this stored copy is ever executed.
  plannedAt: Date,
  results: { type: [mongoose.Schema.Types.Mixed], default: [] },
  error: String
}, { timestamps: true, minimize: false });

commandSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model('Command', commandSchema);
