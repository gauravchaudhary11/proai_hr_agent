import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { sendEmail } from './emailService.js';

const INVITE_HOURS = 7 * 24;
const RESET_HOURS = 1;

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

// The token comes after "#", so browsers never send it to a server and it stays out of access logs.
export async function createPasswordLink(user, hours = INVITE_HOURS) {
  const token = randomBytes(32).toString('hex');
  await User.updateOne({ _id: user._id }, {
    linkHash: hashToken(token), linkExpires: new Date(Date.now() + hours * 60 * 60 * 1000)
  });
  return `${config.appUrl}/set-password#${token}`;
}

export async function sendInvite(user, employee) {
  const link = await createPasswordLink(user);
  const email = await sendEmail({
    to: user.email,
    name: employee.name,
    subject: 'Your PeoplePilot account',
    text: `Hi ${employee.name.split(' ')[0]},\n\nYour HR team created a PeoplePilot account for you. Choose your password here:\n\n${link}\n\nThe link works once and expires in 7 days.`
  });
  // If the email was not sent, HR gets the link and can share it personally.
  return { name: employee.name, email, link: email.status === 'sent' ? undefined : link };
}

export async function sendPasswordReset(emailAddress) {
  const user = await User.findOne({ email: emailAddress.toLowerCase() }).populate('employee');
  if (!user?.employee.active) return;
  const link = await createPasswordLink(user, RESET_HOURS);
  await sendEmail({
    to: user.email,
    name: user.employee.name,
    subject: 'Reset your PeoplePilot password',
    text: `Hi ${user.employee.name.split(' ')[0]},\n\nChoose a new password here:\n\n${link}\n\nThe link works once and expires in 1 hour. If you did not ask for this, ignore this email.`
  });
}

export async function setPasswordWithLink(token, password) {
  // The check and the update are one step, so a link cannot be used twice.
  const user = await User.findOneAndUpdate(
    { linkHash: hashToken(token), linkExpires: { $gt: new Date() } },
    {
      $set: { passwordHash: await bcrypt.hash(password, 10), activatedAt: new Date() },
      $unset: { linkHash: 1, linkExpires: 1 },
      $inc: { tokenVersion: 1 }
    },
    { returnDocument: 'after' }
  );
  if (!user) throw new AppError(400, 'This link has expired or was already used. Ask for a new one.');
  return user;
}

export async function changePassword(userId, currentPassword, newPassword) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!await bcrypt.compare(currentPassword, user.passwordHash)) throw new AppError(400, 'Your current password is incorrect.');
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  user.tokenVersion += 1;
  return user.save();
}
