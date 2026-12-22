// Creates the first HR user, or a new password link for an existing one.
// Usage: npm run create-admin -- "Full Name" name@company.com
import mongoose from 'mongoose';
import { config } from '../config.js';
import { ROLES } from '../constants.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import { createPasswordLink } from '../services/accountService.js';

const [name, emailInput] = process.argv.slice(2);
const email = emailInput?.toLowerCase();
if (!name || !email?.includes('@')) {
  console.error('Usage: npm run create-admin -- "Full Name" name@company.com');
  process.exit(1);
}

await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000 });
await Promise.all([Employee.init(), User.init()]);

let user = await User.findOne({ email });
if (user && user.role !== ROLES.HR) throw new Error('This email belongs to an employee account. Change the role inside the app.');
if (!user) {
  const employee = await Employee.findOne({ email })
    || await Employee.create({ code: `HR-${Date.now().toString(36).toUpperCase()}`, name, department: 'Human Resources', email });
  user = await User.create({ email, role: ROLES.HR, employee: employee._id });
}
console.log(`Database: ${mongoose.connection.name}`);
console.log('Open this private link within 7 days to choose the password. It works once:');
console.log(await createPasswordLink(user));
await mongoose.disconnect();
