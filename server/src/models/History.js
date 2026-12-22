import mongoose from 'mongoose';

const historySchema = new mongoose.Schema({
  actor: { type: String, required: true },
  event: { type: String, required: true },
  detail: { type: String, required: true }
}, { timestamps: true });

export default mongoose.model('History', historySchema);
