// Accounts, email and the outside scheduler. Real MongoDB, but Brevo is replaced, so no email is ever sent.
process.env.JWT_SECRET = 'test-secret-that-is-longer-than-32-characters';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/peoplepilot_test_accounts';
process.env.DEMO_PASSWORD = 'Test-Only-Password1';
process.env.CRON_SECRET = 'cron-secret-that-is-longer-than-32-characters';
process.env.SCAN_CRON = '';
process.env.GEMINI_API_KEY = '';
process.env.BREVO_API_KEY = 'test-key';
process.env.EMAIL_FROM = 'hr@company.test';
process.env.APP_URL = 'https://hr.company.test';

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

const { default: app } = await import('../src/app.js');
const { createToken } = await import('../src/middleware/auth.js');
const { default: Employee } = await import('../src/models/Employee.js');
const { default: Notification } = await import('../src/models/Notification.js');
const { default: Recommendation } = await import('../src/models/Recommendation.js');
const { default: Task } = await import('../src/models/Task.js');
const { default: User } = await import('../src/models/User.js');
const { runScan } = await import('../src/services/scanService.js');
const { seed } = await import('../src/scripts/seedData.js');

const realFetch = globalThis.fetch;
let brevoStatus; let emails; let server; let base; let hr;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith('https://api.brevo.com')) return realFetch(url, options);
  if (brevoStatus === 'down') throw new TypeError('fetch failed');
  if (brevoStatus === 201) emails.push(JSON.parse(options.body));
  return new Response('{}', { status: brevoStatus });
};
async function api(token, method, path, body) {
  const res = await realFetch(base + path, {
    method, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}
const tokenIn = (email) => email.htmlContent.match(/set-password#([a-f0-9]{64})/)[1];
const login = (email, password) => api(null, 'POST', '/auth/login', { email, password });
const asha = { code: 'c1', name: 'Asha Rao', department: 'Legal', email: 'Asha@company.test' };
const PASSWORD = 'a-long-password-1';

before(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  assert.equal(mongoose.connection.name, 'peoplepilot_test_accounts');
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); server.close(); });
beforeEach(async () => {
  await seed();
  brevoStatus = 201; emails = [];
  hr = createToken(await User.findOne({ role: 'HR' }));
});

// Gives Rohan a real-looking address and one approved reminder.
async function approveOneForRohan() {
  const rohan = await Employee.findOneAndUpdate({ code: 'EMP102' }, { email: 'rohan@company.test' });
  await runScan('manual', 'Test');
  const rec = await Recommendation.findOne({ employee: rohan._id, status: 'pending' });
  const result = await api(hr, 'POST', `/recommendations/${rec._id}/approve`, { message: 'Hi Rohan, <b>please</b> finish it.' });
  return { rec, result };
}

test('invite: the person sets a password once and can sign in', async () => {
  const added = await api(hr, 'POST', '/employees', asha);
  assert.equal(added.status, 201);
  assert.equal(added.body.invite.email.status, 'sent');
  assert.equal(added.body.invite.link, undefined);
  assert.equal(emails[0].to[0].email, 'asha@company.test');
  assert.equal((await login('asha@company.test', PASSWORD)).status, 401);

  const token = tokenIn(emails[0]);
  assert.ok(!JSON.stringify(await User.find().select('+linkHash').lean()).includes(token));
  assert.equal((await api(null, 'POST', '/auth/set-password', { token, password: 'short' })).status, 400);
  assert.equal((await api(null, 'POST', '/auth/set-password', { token, password: PASSWORD })).status, 200);
  assert.equal((await api(null, 'POST', '/auth/set-password', { token, password: PASSWORD })).status, 400);

  const session = await login('asha@company.test', PASSWORD);
  assert.equal(session.status, 200);
  assert.equal((await api(session.body.token, 'GET', '/employees')).status, 403);
  const listed = (await api(hr, 'GET', '/employees')).body.employees;
  assert.equal(listed.find((e) => e.code === 'C1').account, 'active');
  assert.ok(!JSON.stringify(listed).match(/passwordHash|linkHash/));
});

test('if the invite email fails, HR gets the link. Expired links do not work', async () => {
  brevoStatus = 401;
  const { invite } = (await api(hr, 'POST', '/employees', asha)).body;
  assert.equal(invite.email.status, 'failed');
  const token = invite.link.split('#')[1];
  await User.updateOne({ email: 'asha@company.test' }, { linkExpires: new Date(Date.now() - 1000) });
  assert.equal((await api(null, 'POST', '/auth/set-password', { token, password: PASSWORD })).status, 400);
});

test('duplicate code or email is refused', async () => {
  await api(hr, 'POST', '/employees', asha);
  assert.equal((await api(hr, 'POST', '/employees', { ...asha, email: 'other@company.test' })).status, 409);
  assert.equal((await api(hr, 'POST', '/employees', { ...asha, code: 'C2' })).status, 409);
  assert.equal((await api(hr, 'POST', '/employees', { code: 'C3', name: 'No Email', department: 'Legal', role: 'HR' })).status, 400);
});

test('password reset gives the same answer for unknown emails and ends old sign-ins', async () => {
  await User.updateOne({ email: 'rohan@hragent.example' }, { email: 'rohan@company.test' });
  const old = (await login('rohan@company.test', process.env.DEMO_PASSWORD)).body.token;
  const known = await api(null, 'POST', '/auth/forgot-password', { email: 'rohan@company.test' });
  const unknown = await api(null, 'POST', '/auth/forgot-password', { email: 'nobody@company.test' });
  assert.deepEqual(known, unknown);
  for (let i = 0; i < 40 && !emails.length; i += 1) await new Promise((r) => setTimeout(r, 25));
  assert.equal(emails.length, 1);
  assert.equal((await api(null, 'POST', '/auth/set-password', { token: tokenIn(emails[0]), password: PASSWORD })).status, 200);
  assert.equal((await api(old, 'GET', '/auth/me')).status, 401);
  const fresh = (await login('rohan@company.test', PASSWORD)).body.token;
  assert.equal((await api(fresh, 'POST', '/auth/change-password', { currentPassword: 'wrong', password: 'another-password-2' })).status, 400);
  const changed = await api(fresh, 'POST', '/auth/change-password', { currentPassword: PASSWORD, password: 'another-password-2' });
  assert.equal((await api(fresh, 'GET', '/auth/me')).status, 401);
  assert.equal((await api(changed.body.token, 'GET', '/auth/me')).status, 200);
});

test('password guessing is stopped per account', async () => {
  for (let i = 0; i < 10; i += 1) assert.equal((await login('guess@company.test', 'wrong')).status, 401);
  assert.equal((await login('guess@company.test', 'wrong')).status, 429);
  assert.equal((await login('meera@hragent.example', process.env.DEMO_PASSWORD)).status, 200);
});

test('a person who left loses access and gets no reminders', async () => {
  await runScan('manual', 'Test');
  const rohan = await Employee.findOne({ code: 'EMP102' });
  const token = createToken(await User.findOne({ employee: rohan._id }));
  const rec = await Recommendation.findOne({ employee: rohan._id });
  assert.equal((await api(hr, 'PATCH', `/employees/${rohan._id}`, { active: false })).status, 200);
  assert.equal((await api(token, 'GET', '/notifications')).status, 401);
  assert.equal((await login('rohan@hragent.example', process.env.DEMO_PASSWORD)).status, 401);
  assert.equal((await api(hr, 'POST', `/recommendations/${rec._id}/approve`, { message: 'Hi' })).status, 409);
  const run = await runScan('manual', 'Test');
  assert.equal(run.issues, 9);
  assert.equal(await Recommendation.countDocuments({ employee: rohan._id, status: 'pending' }), 0);

  const edit = await api(hr, 'PATCH', `/employees/${rohan._id}`, { name: 'Rohan Gupta', department: 'Support' });
  assert.equal(edit.status, 200);
  const [event] = (await api(hr, 'GET', '/history')).body.events;
  assert.equal(event.detail, 'Rohan Gupta: changed department');

  const meera = await Employee.findOne({ code: 'EMP101' });
  assert.equal((await api(hr, 'PATCH', `/employees/${meera._id}`, { active: false })).status, 400);
  assert.equal((await api(hr, 'PATCH', `/employees/${meera._id}`, { role: 'EMPLOYEE' })).status, 400);
});

test('approval sends the approved text by email, with HTML made harmless', async () => {
  const { rec, result } = await approveOneForRohan();
  assert.equal(result.status, 200);
  assert.equal(result.body.email.status, 'sent');
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to[0].email, 'rohan@company.test');
  assert.match(emails[0].htmlContent, /&lt;b&gt;please&lt;\/b&gt;/);
  assert.equal((await api(hr, 'POST', `/recommendations/${rec._id}/email`)).status, 409);
  assert.equal(emails.length, 1);
});

test('a failed email keeps the approval, and HR can send it again once', async () => {
  brevoStatus = 'down';
  const { rec, result } = await approveOneForRohan();
  assert.equal(result.status, 200);
  assert.equal(result.body.email.status, 'failed');
  assert.equal(await Notification.countDocuments(), 1);
  assert.equal((await api(hr, 'GET', '/recommendations/handled')).body.items[0].emailStatus, 'failed');
  brevoStatus = 201;
  const clicks = await Promise.all([1, 2, 3].map(() => api(hr, 'POST', `/recommendations/${rec._id}/email`)));
  assert.deepEqual(clicks.map((c) => c.status).sort(), [200, 409, 409]);
  assert.equal(emails.length, 1);
});

test('demo addresses never receive email', async () => {
  await runScan('manual', 'Test');
  const rec = await Recommendation.findOne({ status: 'pending' });
  const { body } = await api(hr, 'POST', `/recommendations/${rec._id}/approve`, { message: 'Hi' });
  assert.equal(body.email.status, 'off');
  assert.equal(emails.length, 0);
});

test('the next scan finishes an approval that a restart interrupted', async () => {
  const { rec } = await approveOneForRohan();
  await Notification.deleteMany({});
  await Recommendation.updateOne({ _id: rec._id }, { decidedAt: new Date(Date.now() - 5 * 60 * 1000) });
  await runScan('manual', 'Test');
  await runScan('manual', 'Test');
  assert.equal(await Notification.countDocuments({ recommendation: rec._id, emailStatus: 'sent' }), 1);
  assert.equal(emails.length, 2);
});

test('outside scheduler needs the secret', async () => {
  assert.equal((await api(null, 'POST', '/cron/scan')).status, 401);
  assert.equal((await api(hr, 'POST', '/cron/scan')).status, 401);
  const run = await api(process.env.CRON_SECRET, 'POST', '/cron/scan');
  assert.equal(run.status, 200);
  assert.equal(run.body.created, 11);
  assert.equal((await api(process.env.CRON_SECRET, 'POST', '/cron/scan')).body.created, 0);
});

test('HR can add and reschedule a task', async () => {
  const rohan = await Employee.findOne({ code: 'EMP102' });
  const task = { employee: String(rohan._id), type: 'document', title: 'Submit PAN copy', dueDate: '2026-01-10' };
  const added = await api(hr, 'POST', '/tasks', task);
  assert.equal(added.status, 201);
  assert.equal((await api(hr, 'POST', '/tasks', task)).status, 409);
  assert.equal((await api(hr, 'POST', '/tasks', { ...task, title: 'x', dueDate: '2026-02-30' })).status, 400);
  assert.equal((await api(hr, 'PATCH', `/tasks/${added.body.task._id}`, { dueDate: '2030-01-10' })).status, 200);
  assert.equal((await Task.findById(added.body.task._id)).dueDate, '2030-01-10');
  assert.equal((await api(hr, 'PATCH', `/tasks/${added.body.task._id}`, {})).status, 400);
});

test('CSV can add a missing email but never changes one', async () => {
  const send = async (rows) => {
    const form = new FormData();
    form.set('file', new Blob([`employee_code,employee_name,department,task_title,task_type,due_date,status,employee_email\n${rows}`]), 't.csv');
    return (await realFetch(`${base}/tasks/import`, { method: 'POST', headers: { Authorization: `Bearer ${hr}` }, body: form })).json();
  };
  await send('C9,Zoya,Legal,Sign NDA,document,2026-12-01,pending,zoya@company.test');
  await send('C9,Zoya,Legal,Sign NDA,document,2026-12-01,pending,attacker@company.test');
  assert.equal((await Employee.findOne({ code: 'C9' })).email, 'zoya@company.test');
  const clash = await send('C10,Omar,Legal,Sign NDA,document,2026-12-01,pending,zoya@company.test');
  assert.match(clash.errors[0].message, /another employee/);
  assert.equal(await Employee.countDocuments({ code: 'C10' }), 0);
});
