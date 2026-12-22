// Real MongoDB (separate test database), fake Gemini client. Tests our workflow, not Gemini's writing quality.
process.env.JWT_SECRET = 'test-secret-that-is-longer-than-32-characters';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/peoplepilot_test_workflow';
process.env.DEMO_PASSWORD = 'Test-Only-Password1';
process.env.SCAN_CRON = '';
process.env.GEMINI_API_KEY = '';
process.env.BREVO_API_KEY = '';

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
const { detectIssue } = await import('../src/services/detectionService.js');
const { setTestClient } = await import('../src/services/geminiService.js');
const { runScan } = await import('../src/services/scanService.js');
const { seed } = await import('../src/scripts/seedData.js');
const { checkDraft } = await import('../src/utils/checkDraft.js');
const { addDays, daysAgo, today } = await import('../src/utils/dates.js');

let server; let base; let sent; const tokens = {};
const goodItem = (i) => ({
  key: i.key, urgencyReason: 'It is late.', recommendedAction: 'Send a reminder.',
  message: `Hi ${i.firstName}, please note. ${i.dueSentence} HR Team`
});
function useGemini(reply = goodItem) {
  sent = [];
  setTestClient({
    models: {
      async generateContent({ contents }) {
        const { issues } = JSON.parse(contents.slice(contents.indexOf('\n') + 1));
        sent.push(issues);
        const items = issues.map((i) => reply(i, sent.length)).filter(Boolean);
        return { text: JSON.stringify({ items }) };
      }
    }
  });
}
async function api(who, method, path, body) {
  const form = body instanceof FormData;
  const res = await fetch(base + path, {
    method, headers: { ...(who && { Authorization: `Bearer ${tokens[who]}` }), ...(body && !form && { 'Content-Type': 'application/json' }) },
    body: form ? body : body && JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}
const scan = () => runScan('manual', 'Test');
const pending = async () => (await api('hr', 'GET', '/recommendations')).body.items;
const approve = (rec, message = rec.message) => api('hr', 'POST', `/recommendations/${rec._id}/approve`, { message });
const csv = (text) => { const f = new FormData(); f.set('file', new Blob([text]), 't.csv'); return api('hr', 'POST', '/tasks/import', f); };
const HEAD = 'employee_code,employee_name,department,task_title,task_type,due_date,status\n';

before(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  assert.equal(mongoose.connection.name, 'peoplepilot_test_workflow');
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); server.close(); });
beforeEach(async () => {
  await seed();
  useGemini();
  tokens.hr = createToken(await User.findOne({ role: 'HR' }));
  tokens.employee = createToken(await User.findOne({ role: 'EMPLOYEE' }));
});

test('detection rules and priorities', () => {
  const day = '2026-12-22';
  const at = (type, days, status = 'pending') => detectIssue({ type, status, dueDate: addDays(day, days) }, day)?.priority ?? null;
  assert.deepEqual([at('onboarding', -7), at('onboarding', -6), at('onboarding', 2), at('onboarding', 3), at('onboarding', 4)], ['high', 'medium', 'medium', 'low', null]);
  assert.deepEqual([at('training', 0), at('training', -1)], [null, 'medium']);
  assert.deepEqual([at('performance_review', 14), at('performance_review', 15)], ['low', null]);
  assert.equal(at('document', -30, 'completed'), null);
});

test('sign-in and access rules', async () => {
  const good = await api(null, 'POST', '/auth/login', { email: 'meera@hragent.example', password: process.env.DEMO_PASSWORD });
  assert.equal(good.status, 200);
  assert.equal((await api(null, 'POST', '/auth/login', { email: 'meera@hragent.example', password: 'wrong' })).status, 401);
  assert.equal((await api(null, 'POST', '/auth/login', { email: { $ne: '' }, password: 'x' })).status, 400);
  for (const path of ['/dashboard', '/tasks', '/recommendations', '/history']) {
    assert.equal((await api(null, 'GET', path)).status, 401);
    assert.equal((await api('employee', 'GET', path)).status, 403);
    assert.equal((await api('hr', 'GET', path)).status, 200);
  }
  assert.equal((await api('employee', 'POST', '/scan')).status, 403);
});

test('scan to approval updates the database and notifies the employee', async () => {
  const { body, status } = await api('hr', 'POST', '/scan');
  assert.equal(status, 201);
  assert.equal(body.run.issues, 11);
  assert.equal(body.run.created, 11);
  assert.equal(body.run.aiWritten, 11);
  const items = await pending();
  assert.deepEqual(items.map((i) => i.priority), [...Array(3).fill('high'), ...Array(5).fill('medium'), ...Array(3).fill('low')]);
  assert.equal(await Notification.countDocuments(), 0);

  const rec = items.find((i) => i.employee.name === 'Rohan Gupta');
  assert.equal((await approve(rec, 'Edited reminder for Rohan')).status, 200);
  const saved = await Recommendation.findById(rec._id).lean();
  assert.equal(saved.status, 'approved');
  assert.equal(saved.edited, true);
  assert.equal(saved.decidedBy, 'Meera Nair');

  const inbox = (await api('employee', 'GET', '/notifications')).body.notifications;
  assert.deepEqual(inbox.map((n) => n.body), ['Edited reminder for Rohan']);
  assert.equal((await api('hr', 'POST', `/notifications/${inbox[0]._id}/read`)).status, 404);
  assert.equal((await api('employee', 'POST', `/notifications/${inbox[0]._id}/read`)).status, 200);
  assert.ok((await api('hr', 'GET', '/recommendations/handled')).body.items[0].readAt);

  const dash = (await api('hr', 'GET', '/dashboard')).body;
  assert.equal(dash.approved, 1);
  assert.equal(dash.pending, 10);
  assert.equal(dash.timeSaved.minutes, 11 * 3 + 5);
});

test('no duplicates: parallel approvals, repeated scans and parallel scans', async () => {
  const [a, b] = await Promise.allSettled([scan(), scan()]);
  assert.deepEqual([a.status, b.status].sort(), ['fulfilled', 'rejected']);
  const [rec] = await pending();
  const statuses = (await Promise.all([1, 2, 3, 4].map(() => approve(rec)))).map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 409, 409, 409]);
  assert.equal(await Notification.countDocuments(), 1);

  sent = [];
  const again = await scan();
  assert.equal(again.created, 0);
  assert.equal(again.skipped, 11);
  assert.equal(sent.length, 0);

  await Recommendation.updateOne({ _id: rec._id }, { decidedAt: daysAgo(4) });
  assert.equal((await scan()).created, 1);
  assert.equal((await Recommendation.findOne({ task: rec.task._id ?? rec.task, status: 'pending' })).reminderNumber, 2);
});

test('dismissed recommendations stay away for the cooldown', async () => {
  await scan();
  const [rec] = await pending();
  assert.equal((await api('hr', 'POST', `/recommendations/${rec._id}/dismiss`, { note: 'On leave' })).status, 200);
  assert.equal((await approve(rec)).status, 409);
  assert.equal((await scan()).created, 0);
  await Recommendation.updateOne({ _id: rec._id }, { decidedAt: daysAgo(8) });
  assert.equal((await scan()).created, 1);
});

test('completed or rescheduled tasks never trigger a reminder', async () => {
  await scan();
  const [one, two, three] = await pending();
  assert.equal((await api('hr', 'PATCH', `/tasks/${one.task}`, { status: 'completed' })).status, 200);
  assert.equal((await Recommendation.findById(one._id)).status, 'closed');
  await Task.updateOne({ _id: two.task }, { status: 'completed' });
  assert.equal((await approve(two)).status, 409);
  await Task.updateOne({ _id: three.task }, { dueDate: addDays(today(), -2) });
  const run = await scan();
  assert.equal(run.closed, 1);
  assert.equal(run.created, 1);
  assert.equal(await Notification.countDocuments(), 0);
});

test('without AI the issues are still found, no text is invented, and a later scan fills it in', async () => {
  setTestClient(null);
  const run = await scan();
  assert.equal(run.created, 11);
  assert.equal(run.aiWritten, 0);
  assert.match(run.aiError, /GEMINI_API_KEY/);
  const [rec, own] = await pending();
  assert.equal(rec.message, '');
  assert.equal(rec.reason, undefined);
  assert.equal((await approve(rec, ' ')).status, 400);
  assert.equal((await api('hr', 'PATCH', `/recommendations/${own._id}`, { message: 'Written by HR' })).status, 200);

  useGemini();
  assert.equal((await scan()).aiWritten, 10);
  assert.equal((await Recommendation.findById(own._id)).message, 'Written by HR');
});

test('drafts with a wrong name, wrong date or missing item are not used', async () => {
  useGemini((i) => {
    if (i.firstName === 'Kabir') return { ...goodItem(i), message: `Hi Rohan, ${i.dueSentence} HR Team` };
    if (i.firstName === 'Vikram') return { ...goodItem(i), message: 'Hi Vikram, please finish it by 1 January 2020. HR Team' };
    if (i.firstName === 'Neha') return null;
    return goodItem(i);
  });
  const run = await scan();
  assert.equal(run.aiWritten, 7);
  assert.equal(run.aiMissing, 4);
  assert.equal(await Recommendation.countDocuments({ aiStatus: 'failed', message: '' }), 4);
  const late = { firstName: 'Asha', dueSentence: 'It was due on 1 May 2026.', timing: '4 days overdue' };
  const soon = { ...late, dueSentence: 'due on 1 May 2026.', timing: 'due in 3 days' };
  const draft = (message, urgencyReason = 'Needs attention.', due = 'was') => ({ message: `Hi Asha. It ${due} due on 1 May 2026. ${message}`, urgencyReason, recommendedAction: 'Follow up.' });
  assert.match(checkDraft(draft('[link]'), late), /placeholder/);
  assert.match(checkDraft(draft('Please finish.', 'The deadline is today.'), late), /not overdue/);
  assert.match(checkDraft(draft('This is overdue.', 'x', 'is'), soon), /when it is not/);
  assert.match(checkDraft(draft('Please prepare.'), soon), /when it is not/);
  assert.equal(checkDraft(draft('It is not overdue yet.', 'x', 'is'), soon), null);
  assert.equal(checkDraft(draft('This is overdue.'), late), null);
  assert.match(checkDraft(draft('This is 4 days overdue.'), late), /counts days/);
  assert.match(checkDraft(draft('Reply on WhatsApp.'), late), /channel/);
});

test('invalid AI output and quota errors are reported, not hidden', async () => {
  for (const [generateContent, expected] of [
    [async () => ({ text: 'not json' }), /unexpected format/],
    [async () => ({ text: '{"items":[{"key":"T1"}]}' }), /unexpected format/],
    [async () => { throw Object.assign(new Error('quota'), { status: 429 }); }, /quota/]
  ]) {
    setTestClient({ models: { generateContent } });
    const run = await scan();
    assert.equal(run.aiWritten, 0);
    assert.match(run.aiError, expected);
  }
});

test('CSV import adds, updates and reports bad rows', async () => {
  const due = addDays(today(), -10);
  const good = `EMP900,"Asha Rao",Legal,"Submit ID, front and back",Document,${due},Pending\n`;
  const first = (await csv(`${HEAD}${good}EMP901,B,Legal,Task,unknown,${due},pending\nEMP902,C,Legal,Task,training,2026-02-30,pending\n`)).body;
  assert.equal(first.added, 1);
  assert.deepEqual(first.errors.map((e) => e.line), [3, 4]);
  assert.equal(await Employee.countDocuments({ code: 'EMP901' }), 0);
  const second = (await csv(HEAD + good)).body;
  assert.deepEqual([second.added, second.updated, second.unchanged], [0, 0, 1]);
  assert.equal((await csv(HEAD + good.replace('Pending', 'completed'))).body.updated, 1);
  assert.equal((await csv('a,b\n1,2\n')).status, 400);
  assert.equal((await csv('')).status, 400);
  assert.equal((await csv('x'.repeat(1024 * 1024 + 1))).status, 413);
  await csv(HEAD + good);
  assert.equal((await scan()).issues, 12);
});

test('if the notification cannot be created, the item goes back to HR', async () => {
  await scan();
  const [rec] = await pending();
  await Notification.create({ employee: rec.employee._id, recommendation: rec._id, title: 't', body: 'b', deadline: rec.deadline });
  assert.equal((await approve(rec)).status, 500);
  const saved = await Recommendation.findById(rec._id);
  assert.equal(saved.status, 'pending');
  assert.equal(saved.openKey, String(rec.task));
});

test('a draft written before the deadline is replaced after the deadline passes', async () => {
  await scan();
  const [rec, own] = (await pending()).filter((i) => i.daysOverdue === 0 && i.issue === 'Pending document submission' || i.issue === 'Incomplete onboarding' && i.daysOverdue === 0);
  await api('hr', 'PATCH', `/recommendations/${own._id}`, { message: 'Written by HR' });
  // Move both deadlines into the past, as if some days went by without a decision.
  for (const [i, days] of [[rec, -1], [own, -2]]) {
    await Task.updateOne({ _id: i.task }, { dueDate: addDays(today(), days) });
    await Recommendation.updateOne({ _id: i._id }, { deadline: addDays(today(), days) });
  }
  const blocked = await approve(rec);
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error.message, /deadline has passed/);

  const run = await scan();
  assert.equal(run.created, 0);
  assert.equal(run.aiWritten, 1);
  const fresh = (await pending()).find((i) => i._id === rec._id);
  assert.match(fresh.message, /was due on/);
  assert.equal((await Recommendation.findById(own._id)).message, 'Written by HR');
  assert.equal((await approve(fresh)).status, 200);
});

test('employee reply: HR confirms done, answers help, and the agent waits for HR', async () => {
  await scan();
  const rec = (await pending()).find((i) => i.employee.name === 'Rohan Gupta');
  await approve(rec);
  const [reminder] = (await api('employee', 'GET', '/notifications')).body.notifications;
  assert.equal(reminder.taskOpen, true);
  const reply = (who, body) => api(who, 'POST', `/notifications/${reminder._id}/reply`, body);
  const handle = (action, body) => api('hr', 'POST', `/replies/${reminder._id}/${action}`, body);
  const openReplies = async () => (await api('hr', 'GET', '/replies')).body.replies;
  const taskStatus = async () => (await Task.findById(rec.task._id ?? rec.task)).status;

  assert.equal((await reply('hr', { kind: 'done' })).status, 404); // only the person who got the reminder
  assert.equal((await reply('employee', { kind: 'other' })).status, 400);
  assert.equal((await reply('employee', { kind: 'help', note: '  ' })).status, 400);
  assert.equal((await api('employee', 'GET', '/replies')).status, 403);
  assert.equal((await api('employee', 'POST', `/replies/${reminder._id}/confirm`)).status, 403);

  // Help: the task stays open, and no new reminder is made even after the cooldown.
  assert.equal((await reply('employee', { kind: 'help', note: 'Which document?' })).status, 200);
  const [item] = await openReplies();
  assert.deepEqual([item.employee.name, item.reply.kind, item.reply.note], ['Rohan Gupta', 'help', 'Which document?']);
  await Recommendation.updateOne({ _id: rec._id }, { decidedAt: daysAgo(5) });
  assert.equal((await scan()).created, 0);
  assert.equal((await handle('confirm')).status, 409); // nobody said it is done
  assert.equal((await handle('answer', { answer: '' })).status, 400);
  assert.equal((await handle('answer', { answer: 'An electricity bill is fine.' })).status, 200);
  assert.equal((await handle('answer', { answer: 'Again' })).status, 409);
  assert.equal((await openReplies()).length, 0);
  assert.equal((await api('employee', 'GET', '/notifications')).body.notifications[0].reply.answer, 'An electricity bill is fine.');

  // HR answered, so the agent may prepare a follow-up. A new reply blocks it until HR handles the reply.
  assert.equal((await scan()).created, 1);
  const followUp = (await pending()).find((i) => i.employee.name === 'Rohan Gupta' && i.reminderNumber === 2);
  const twice = await Promise.all([reply('employee', { kind: 'done' }), reply('employee', { kind: 'done' })]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await approve(followUp)).status, 409);
  assert.notEqual(await taskStatus(), 'completed'); // the employee cannot complete it alone

  assert.equal((await handle('confirm')).status, 200);
  assert.equal(await taskStatus(), 'completed');
  assert.equal((await Recommendation.findById(followUp._id)).status, 'closed');
  assert.equal((await api('employee', 'GET', '/notifications')).body.notifications[0].taskOpen, false);
  assert.equal((await reply('employee', { kind: 'help', note: 'Late question' })).status, 409);
});
