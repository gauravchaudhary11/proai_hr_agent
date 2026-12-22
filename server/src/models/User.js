import mongoose from 'mongoose';
import { ROLES } from '../constants.js';

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true },
  role: { type: String, enum: Object.values(ROLES), required: true },
  employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true, unique: true },

  // Empty until the person opens the invite link and chooses a password.
  passwordHash: { type: String, select: false },
  activatedAt: Date,

  // One-time link for an invite or a password reset. Only a hash is stored, so a database leak does not expose links.
  linkHash: { type: String, select: false },
  linkExpires: Date,

  // Increased when the password changes or the person leaves. Older sign-ins stop working at once.
  tokenVersion: { type: Number, default: 0 }
}, { timestamps: true });

export default mongoose.model('User', userSchema);
