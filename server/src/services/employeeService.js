import { ROLES } from '../constants.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { sendInvite } from './accountService.js';
import { closeRecommendations } from './scanService.js';

async function checkNotUsed(field, value, exceptId) {
  if (value && await Employee.exists({ [field]: value, _id: { $ne: exceptId } })) {
    throw new AppError(409, `Another employee already has this ${field === 'code' ? 'employee code' : 'email'}.`);
  }
}

async function checkManager(managerId, employeeId) {
  if (!managerId) return;
  if (managerId === String(employeeId)) throw new AppError(400, 'A person cannot be their own manager.');
  if (!await Employee.exists({ _id: managerId, active: true })) throw new AppError(400, 'Choose an active employee as the manager.');
}

export async function listEmployees() {
  const employees = await Employee.find().sort('name').lean();
  const users = await User.find().lean();
  return employees.map((employee) => {
    const user = users.find((u) => u.employee.equals(employee._id));
    let account = 'none';
    if (user) account = user.activatedAt ? 'active' : 'invited';
    return { ...employee, account, role: user?.role };
  });
}

// With an email, the person also gets an account and an invite.
export async function addEmployee({ role, ...details }) {
  await checkNotUsed('code', details.code);
  await checkNotUsed('email', details.email);
  await checkManager(details.manager);
  const employee = await Employee.create(details);
  const invite = employee.email ? await inviteEmployee(employee._id, role) : undefined;
  return { employee, invite };
}

export async function inviteEmployee(id, role = ROLES.EMPLOYEE) {
  const employee = await Employee.findById(id);
  if (!employee) throw new AppError(404, 'Employee not found.');
  if (!employee.active) throw new AppError(409, 'This employee is inactive.');
  if (!employee.email) throw new AppError(400, 'Add an email address first.');

  let user = await User.findOne({ employee: id });
  if (user?.activatedAt) throw new AppError(409, 'This account is already active. The person can use "Forgot password".');
  if (!user) user = await User.create({ email: employee.email, role, employee: id });
  return sendInvite(user, employee);
}

export async function updateEmployee(id, { role, ...details }, currentUser) {
  const employee = await Employee.findById(id);
  if (!employee) throw new AppError(404, 'Employee not found.');
  const user = await User.findOne({ employee: id });

  const isSelf = currentUser.employee._id.equals(id);
  if (isSelf && (role === ROLES.EMPLOYEE || details.active === false)) {
    throw new AppError(400, 'You cannot remove your own HR access. Ask another HR user.');
  }

  if (details.email) await checkNotUsed('email', details.email, id);
  await checkManager(details.manager, id);
  const emailChanged = details.email && details.email !== employee.email;

  if (user) {
    const changes = {};
    if (role) changes.role = role;
    if (emailChanged) changes.email = details.email;
    const update = { $set: changes };
    // Old links and sign-ins must not outlive a new address or a departure.
    if (emailChanged || details.active === false) Object.assign(update, { $unset: { linkHash: 1, linkExpires: 1 }, $inc: { tokenVersion: 1 } });
    await User.updateOne({ _id: user._id }, update);
  }
  employee.set(details);
  const changed = employee.modifiedPaths().filter((path) => path in details);
  if (user && role && role !== user.role) changed.push(`role to ${role}`);
  await employee.save();
  if (details.active === false) await closeRecommendations({ employee: id }, 'The employee is no longer active');
  return { employee, changed };
}
