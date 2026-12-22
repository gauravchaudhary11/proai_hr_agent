import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
  // Unique, so one recommendation can never send two notifications.
  recommendation: { type: mongoose.Schema.Types.ObjectId, ref: 'Recommendation', required: true, unique: true },
  title: { type: String, required: true },
  body: { type: String, required: true },
  deadline: { type: String, required: true },
  readAt: Date,
  emailStatus: { type: String, enum: ['sending', 'sent', 'failed', 'off'], default: 'sending' },
  emailError: String
}, { timestamps: true });

export default mongoose.model('Notification', notificationSchema);
