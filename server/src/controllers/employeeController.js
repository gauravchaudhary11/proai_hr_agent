import { addEmployee, inviteEmployee, listEmployees, updateEmployee } from '../services/employeeService.js';
import { addHistory } from '../services/historyService.js';

export async function getEmployees(req, res) {
  res.json({ employees: await listEmployees() });
}

export async function createEmployee(req, res) {
  const result = await addEmployee(req.body);
  await addHistory(req.user.employee.name, 'Employee added', `${result.employee.name} (${result.employee.code})`);
  res.status(201).json(result);
}

export async function editEmployee(req, res) {
  const { employee, changed } = await updateEmployee(req.params.id, req.body, req.user);
  if (changed.length) await addHistory(req.user.employee.name, 'Employee updated', `${employee.name}: changed ${changed.join(', ')}`);
  res.json({ employee });
}

export async function invite(req, res) {
  const result = await inviteEmployee(req.params.id, req.body.role);
  await addHistory(req.user.employee.name, 'Invite created', `${result.name}: ${result.email.status === 'sent' ? 'invite emailed' : 'invite link shown to HR'}`);
  res.json({ invite: result });
}
