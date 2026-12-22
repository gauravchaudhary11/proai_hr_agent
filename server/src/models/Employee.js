import mongoose from 'mongoose';

const employeeSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  department: { type: String, required: true },
  email: { type: String, lowercase: true, unique: true, sparse: true }, // reminders go here
  manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee' },
  active: { type: Boolean, default: true } // false after the person leaves
}, { timestamps: true });

export default mongoose.model('Employee', employeeSchema);
