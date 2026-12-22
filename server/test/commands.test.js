// Real MongoDB (separate test database), scripted Gemini. Tests what the server allows, not how well Gemini understands.
process.env.JWT_SECRET = 'test-secret-that-is-longer-than-32-characters';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/peoplepilot_test_commands';
process.env.DEMO_PASSWORD = 'Test-Only-Password1';
process.env.SCAN_CRON = '';
process.env.GEMINI_API_KEY = '';
process.env.BREVO_API_KEY = '';

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

const { default: app } = await import('../src/app.js');
const { createToken } = await import('../src/middleware/auth.js');
const { default: Command } = await import('../src/models/Command.js');
const { default: Employee } = await import('../src/models/Employee.js');
const { default: History } = await import('../src/models/History.js');
const { default: Notification } = await import('../src/models/Notification.js');
const { default: Recommendation } = await import('../src/models/Recommendation.js');
const { default: Task } = await import('../src/models/Task.js');
const { default: User } = await import('../src/models/User.js');
const { setTestClient } = await import('../src/services/geminiService.js');
const { runScan } = await import('../src/services/scanService.js');
const { seed, seedOldReminders } = await import('../src/scripts/seedData.js');
const { today } = await import('../src/utils/dates.js');

let server; let base; let requests; let questions; const tokens = {};

// Each entry is one Gemini answer: a list of [function, arguments], a text, or an error.
function gemini(...answers) {
  requests = [];
  setTestClient({ models: { async generateContent(request) {
    if (request.config.systemInstruction.startsWith('You help HR prepare')) {
      requests.push({ contents: request.contents, mode: 'QUESTIONS' });
      if (questions instanceof Error) throw questions;
      return { text: JSON.stringify({ questions }) };
    }
    requests.push(structuredClone({ contents: request.contents, mode: request.config.toolConfig.functionCallingConfig.mode }));
    const answer = answers.shift() ?? 'Done.';
    if (answer instanceof Error) throw answer;
    const parts = typeof answer === 'string'
      ? [{ text: 'PRIVATE REASONING', thought: true }, { text: answer }]
      : answer.map(([name, args]) => ({ functionCall: { name, args } }));
    return { candidates: [{ content: { role: 'model', parts } }] };
  } } });
}
async function call(who, method, path, body) {
  const res = await fetch(base + path, {
    method, headers: { ...(who && { Authorization: `Bearer ${tokens[who]}` }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body)
  });
  const lines = (await res.text()).trim().split('\n').map((line) => JSON.parse(line));
  return { status: res.status, lines, body: lines[0], command: lines.at(-1).command };
}
const run = async (text, ...answers) => { if (answers.length) gemini(...answers); return (await call('hr', 'POST', '/commands', { text })).command; };
const confirm = (command, items = command.plan.items) => call('hr', 'POST', `/commands/${command._id}/confirm`, { items: items.map(({ key, message }) => ({ key, message })) });
const snapshot = async () => JSON.stringify([await Task.find().lean(), await Notification.find().lean(), await Recommendation.find().lean(), await Employee.find().lean()]);

before(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  assert.equal(mongoose.connection.name, 'peoplepilot_test_commands');
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); server.close(); });
beforeEach(async () => {
  await seed();
  for (const [name, email] of [['hr', 'meera'], ['employee', 'rohan'], ['manager', 'vikram']]) {
    tokens[name] = createToken(await User.findOne({ email: `${email}@hragent.example` }));
  }
});

test('only HR can use commands, and input is validated', async () => {
  gemini();
  assert.equal((await call(null, 'POST', '/commands', { text: 'Show overdue' })).status, 401);
  assert.equal((await call('employee', 'POST', '/commands', { text: 'Show overdue' })).status, 403);
  assert.equal((await call('employee', 'GET', '/commands')).status, 403);
  assert.equal((await call('hr', 'POST', '/commands', { text: ' ' })).status, 400);
  assert.equal((await call('hr', 'POST', '/commands', { text: { $ne: 1 } })).status, 400);
  assert.equal(requests.length, 0);
});

test('a read command returns real records, real events and changes nothing', async () => {
  const before_ = await snapshot();
  gemini([['find_tasks', { show: 'overdue' }]], '6 tasks are overdue.');
  const { lines, command } = await call('hr', 'POST', '/commands', { text: 'Show all overdue employee tasks' });
  const overdue = await Task.countDocuments({ status: { $ne: 'completed' }, dueDate: { $lt: today() } });
  assert.equal(command.status, 'done');
  assert.equal(command.cards[0].rows.length, overdue);
  assert.equal(command.summary, '6 tasks are overdue.');
  assert.equal(command.plan, undefined);
  assert.equal(await snapshot(), before_);

  // Every event is sent while it runs: first "running", later "done".
  const events = lines.filter((line) => line.event).map((line) => line.event);
  assert.deepEqual(events.slice(0, 2).map((e) => [e.name, e.status]), [['Understanding user command', 'running'], ['Understanding user command', 'done']]);
  assert.ok(events.some((e) => e.name === 'Retrieving database records' && e.detail.startsWith('15 open tasks')));
  assert.ok(!JSON.stringify(lines).includes('PRIVATE REASONING'));

  // The first call must pick a function. Gemini never sees email addresses.
  assert.deepEqual(requests.map((r) => r.mode), ['ANY', 'AUTO']);
  assert.ok(!JSON.stringify(requests).includes('@hragent.example'));
});

test('employee details show the stored records and change nothing', async () => {
  const rohan = await Employee.findOne({ name: 'Rohan Gupta' });
  await Notification.create({ employee: rohan._id, recommendation: new mongoose.Types.ObjectId(), title: 'Reminder: Address proof', body: 'Hi', deadline: today(),
    reply: { kind: 'help', note: 'SECRET NOTE', at: new Date(), open: true } });
  const before_ = await snapshot();
  const command = await run('Show complete details of Rohan', [['get_employee_details', { employeeName: 'rohan' }]], 'Rohan has 2 overdue tasks.');
  const [card] = command.cards;
  const own = await Task.find({ employee: rohan._id });
  assert.deepEqual([card.kind, card.title, card.manager, card.email, card.active], ['employee', 'Rohan Gupta', 'Vikram Joshi', rohan.email, true]);
  assert.equal(card.rows.length, own.filter((task) => task.status !== 'completed').length);
  assert.equal(card.rows.length + card.completed.length, own.length);
  assert.deepEqual([card.reminderCount, card.reminders[0].reply.note, card.waitingReplies], [1, 'SECRET NOTE', 1]);
  assert.equal(command.summary, 'Rohan has 2 overdue tasks.');
  assert.equal(await snapshot(), before_);
  // Gemini never sees the email address or what the employee wrote.
  assert.doesNotMatch(JSON.stringify(requests), /@hragent|SECRET NOTE/);
  assert.match(JSON.stringify(requests), /Rohan replied to a reminder and HR has not answered yet/);
});

test('employee details work for managers, codes, people who left and unclear names', async () => {
  const details = async (employeeName) => (await run('Details', [['get_employee_details', { employeeName }]], 'Done.')).cards[0];
  const vikram = await Employee.findOne({ name: 'Vikram Joshi' });
  const manager = await details(vikram.code.toLowerCase());
  assert.equal(manager.title, 'Vikram Joshi');
  assert.equal(manager.team.length, await Employee.countDocuments({ manager: vikram._id, active: true }));
  assert.ok(manager.team.some((member) => member.overdue > 0));

  await Employee.updateOne({ name: 'Rohan Gupta' }, { active: false });
  const left = await details('Rohan Gupta');
  assert.deepEqual([left.active, left.next], [false, []]);

  await Employee.create({ code: 'EMP900', name: 'Rohan Das', department: 'Legal' });
  const unclear = await details('Rohan');
  assert.deepEqual([unclear.kind, unclear.options.sort()], ['question', ['Rohan Das', 'Rohan Gupta']]);
  assert.equal((await details('.*')).kind, 'question');
  assert.match((await details('Nobody')).title, /No employee called "Nobody"/);
});

test('insights count the records correctly and change nothing', async () => {
  const rohan = await Employee.findOne({ name: 'Rohan Gupta' });
  const [done, open] = [await Task.findOne({ employee: rohan._id, status: 'completed' }), await Task.findOne({ employee: rohan._id, status: 'pending' })];
  for (const [task, edited, readAt, reply] of [[done, false, new Date(), { kind: 'done', at: new Date(), open: false }], [open, true, undefined, undefined]]) {
    const rec = await Recommendation.create({ employee: rohan._id, task: task._id, issue: 'Late', taskTitle: task.title, deadline: task.dueDate, daysOverdue: 1, priority: 'low', status: 'approved', edited });
    await Notification.create({ employee: rohan._id, recommendation: rec._id, title: 'Reminder', body: 'Hi', deadline: task.dueDate, readAt, reply });
  }
  await Notification.create({ employee: rohan._id, kind: 'team', recommendation: new mongoose.Types.ObjectId(), title: 'Team', body: 'Hi', deadline: today() });
  const before_ = await snapshot();
  const command = await run('Which department is late', [['get_insights', {}]], 'Sales has 2 overdue tasks.');
  const [card] = command.cards;
  // From the demo data: Rohan in Sales is 9 and 4 days late.
  assert.deepEqual(card.departments[0], { name: 'Sales', employees: 2, open: 3, overdue: 2, averageDaysLate: 6.5 });
  assert.equal(card.headline, 'Most overdue tasks: Sales (2)');
  assert.deepEqual([card.open, card.overdue, card.averageDaysLate], [15, 6, 6]);
  assert.equal(card.types.reduce((sum, item) => sum + item.overdue, 0), 6);
  assert.deepEqual(card.reminders, { sent: 2, read: 1, replied: 1, tasks: 2, completed: 1, approvedDrafts: 2, unedited: 1 });
  assert.equal(command.summary, 'Sales has 2 overdue tasks.');
  assert.equal(await snapshot(), before_);
  assert.doesNotMatch(JSON.stringify(requests), /@hragent|Rohan/);
});

test('a meeting brief lists stored facts, checks the questions and changes nothing', async () => {
  await seedOldReminders();
  const rohan = await Employee.findOne({ name: 'Rohan Gupta' });
  const rec = await Recommendation.findOne({ employee: rohan._id });
  const address = await Task.findOne({ employee: rohan._id, title: 'Submit address proof' });
  await Notification.create({ employee: rohan._id, recommendation: new mongoose.Types.ObjectId(), title: 'Reminder: Submit address proof', body: 'Hi', deadline: address.dueDate,
    reply: { kind: 'help', note: 'SECRET NOTE', at: new Date(), open: true } });
  assert.ok(rec);
  const before_ = await snapshot();
  questions = ['What is blocking the orientation?', 'Is a family problem the reason?', 'Why are you 99 days late?', 'Finish it now.'];
  const command = await run('Prepare me for a meeting with Rohan', [['get_meeting_brief', { employeeName: 'Rohan' }]]);
  const [card] = command.cards;
  assert.deepEqual([command.status, card.kind, card.title], ['done', 'brief', 'Meeting brief: Rohan Gupta']);
  assert.deepEqual(card.points.map((point) => [point.title, point.detail]), [
    ['Asked for help: Submit address proof', '"SECRET NOTE"'],
    ['Complete new joiner orientation', '9 days overdue, in progress. Reminded 4 days ago, no reply yet'],
    ['Submit address proof', '4 days overdue, pending'],
    ['Completed work', 'Set up company laptop']
  ]);
  assert.deepEqual([card.byAi, card.questions], [true, ['What is blocking the orientation?']]);
  assert.deepEqual(requests.map((request) => request.mode), ['ANY', 'QUESTIONS']);
  assert.doesNotMatch(JSON.stringify(requests), /SECRET NOTE|@hragent/);
  assert.doesNotMatch(JSON.stringify(card), /forAi/);
  assert.equal(await snapshot(), before_);
});

test('a meeting brief works without Gemini, for managers and only for active people', async () => {
  const offline = () => new TypeError('fetch failed');
  questions = offline();
  const alone = (await run('Prepare me for a meeting with Vikram Joshi', offline(), offline()));
  assert.equal(alone.status, 'done');
  assert.ok(alone.cards[0].points.some((point) => point.title === 'Overdue tasks in the team'));
  assert.equal(alone.cards[0].byAi, false);
  assert.match(alone.cards[0].questions[0], /What is blocking "Workplace safety training"/);
  assert.match(alone.cards[0].problem, /could not be reached/);

  const brief = async (employeeName) => (await run('Meeting', [['get_meeting_brief', { employeeName }]])).cards[0];
  await Task.deleteMany({ employee: await Employee.findOne({ name: 'Neha Kulkarni' }) });
  const empty = await brief('Neha'); // nothing to talk about, so Gemini writes no questions
  assert.deepEqual([empty.points, empty.questions, requests.length], [[], [], 1]);
  await Employee.updateOne({ name: 'Rohan Gupta' }, { active: false });
  assert.equal((await brief('Rohan')).kind, 'notice');
  assert.equal((await brief('Nobody')).kind, 'question');
});

const ESCALATE = 'Escalate reminders with no reply';
const escalate = () => run(ESCALATE, [['prepare_escalations', {}]]);

test('reminders without a reply are escalated to the manager once', async () => {
  await seedOldReminders();
  const before_ = await snapshot();
  assert.equal((await call('hr', 'GET', '/dashboard')).body.escalations, 2);
  const command = await escalate();
  const [item] = command.plan.items;
  assert.deepEqual([command.status, command.plan.action, command.plan.items.length, item.title], ['waiting', 'escalations', 1, 'Vikram Joshi, Operations']);
  assert.match(item.message, /Rohan Gupta: Complete new joiner orientation[^]*Ishita Sen: Submit education certificates/);
  assert.match(item.notes.join(), /Reminded 4 days ago, not read, no reply[^]*Reminded 5 days ago, read, no reply/);
  assert.doesNotMatch(item.message, /not read/);
  assert.equal(await snapshot(), before_);

  // A copy of the same plan cannot remind the manager twice.
  const copy = await escalate();
  assert.equal((await confirm(command)).command.status, 'executed');
  assert.match((await confirm(copy)).command.results[0].detail, /already reminded/);
  assert.equal(await Notification.countDocuments({ kind: 'team' }), 1);
  assert.equal((await call('hr', 'GET', '/dashboard')).body.escalations, 0);
  assert.equal((await escalate()).plan, undefined);
});

test('only old, unanswered reminders about the same deadline are escalated', async () => {
  const names = async () => (await escalate()).plan?.items.flatMap((item) => item.notes.map((note) => note.split(' ')[0])) ?? [];
  assert.deepEqual(await names(), []);
  await seedOldReminders();
  assert.deepEqual(await names(), ['Rohan', 'Ishita']);

  const rohan = await Employee.findOne({ name: 'Rohan Gupta' });
  const ishita = await Employee.findOne({ name: 'Ishita Sen' });
  await Task.updateOne({ employee: ishita._id, title: 'Submit education certificates' }, { status: 'completed' });
  assert.deepEqual(await names(), ['Rohan']);

  // The employee replies after HR opened the preview.
  const preview = await escalate();
  await Notification.updateOne({ employee: rohan._id }, { reply: { kind: 'help', at: new Date(), open: true } });
  assert.match((await confirm(preview)).command.results[0].detail, /replied since the preview/);
  assert.equal(await Notification.countDocuments({ kind: 'team' }), 0);
  assert.deepEqual(await names(), []);

  await Notification.updateOne({ employee: rohan._id }, { $unset: { reply: 1 } });
  assert.deepEqual(await names(), ['Rohan']);
  await Task.updateOne({ employee: rohan._id, title: 'Complete new joiner orientation' }, { dueDate: '2020-01-01' });
  assert.deepEqual(await names(), []);
});

test('the insights command and its buttons work without Gemini', async () => {
  const offline = () => [new TypeError('fetch failed'), new TypeError('fetch failed')];
  const report = await run('Which department has the most delays?', ...offline());
  assert.equal(report.cards[0].headline, 'Most overdue tasks: Sales (2)');
  const [show, prepare] = report.cards[0].next;
  assert.equal((await run(show, ...offline())).cards[0].rows.length, 2);
  const plan = await run(prepare, ...offline());
  assert.deepEqual([plan.status, plan.plan.items.length, plan.plan.items[0].title], ['waiting', 1, 'Vikram Joshi, Operations']);
});

test('insights handle one department, a tie and no overdue work', async () => {
  const insights = async (args) => (await run('Report', [['get_insights', args]], 'Done.')).cards[0];
  const sales = await insights({ department: 'sales' });
  assert.deepEqual([sales.departments.length, sales.overdue], [1, 2]);
  assert.equal((await insights({ department: 'Space' })).kind, 'question');

  const rohan = await Employee.findOne({ name: 'Rohan Gupta' });
  await Task.updateMany({ employee: rohan._id }, { status: 'completed' });
  assert.match((await insights({})).headline, /Engineering.*\(1 each\)/);

  await Task.updateMany({}, { status: 'completed' });
  const none = await insights({});
  assert.deepEqual([none.headline, none.overdue, none.averageDaysLate, none.next], ['Nothing is overdue', 0, 0, []]);
});

test('a broken connection is tried again, and employee details work without Gemini', async () => {
  const offline = () => new TypeError('fetch failed');
  const retried = await run('Rohan ki detail', offline(), [['get_employee_details', { employeeName: 'Rohan' }]], 'Done.');
  assert.deepEqual([retried.status, retried.cards[0].title], ['done', 'Rohan Gupta']);

  const builtIn = await run('Show complete details of Rohan', offline(), offline());
  assert.deepEqual([builtIn.status, builtIn.cards[0].title], ['done', 'Rohan Gupta']);
  assert.ok(builtIn.events.some((event) => event.name === 'Using the built-in command'));

  const failed = await run('Rohan ki detail', offline(), offline());
  assert.match(failed.error, /could not be reached/);
});

test('a summary with a number that is not in the records is not shown', async () => {
  const command = await run('Show overdue', [['find_tasks', { show: 'overdue' }]], '97 tasks are overdue.');
  assert.equal(command.summary, undefined);
  assert.equal(command.status, 'done');
});

test('unknown functions and wrong arguments never run', async () => {
  const before_ = await snapshot();
  const command = await run('Delete everyone',
    [['delete_employees', { all: true }], ['constructor', {}]],
    [['find_tasks', { show: 'overdue', $where: '1' }], ['prepare_reschedule', { moveByDays: 9999 }]],
    [['find_tasks', { show: 'everything' }]]);
  assert.equal(command.status, 'failed');
  assert.match(command.error, /could not be turned into/);
  assert.equal(command.events.filter((e) => e.name === 'Calling authorized backend function' && e.status === 'failed').length, 5);
  assert.equal(await snapshot(), before_);
});

test('unclear commands become a question', async () => {
  const asked = await run('Do the thing', [['ask_user', { question: 'What should I prepare?', options: ['Show all overdue employee tasks'] }]]);
  assert.deepEqual([asked.status, asked.cards[0].kind, asked.cards[0].options.length], ['done', 'question', 1]);

  await Employee.create({ code: 'EMP200', name: 'Rohan Das', department: 'Sales' });
  const twoPeople = await run('Tasks of Rohan', [['find_tasks', { show: 'all_open', employeeName: 'rohan' }]]);
  assert.deepEqual(twoPeople.cards[0].options.sort(), ['Rohan Das', 'Rohan Gupta']);
  const nobody = await run('Tasks of Zoya', [['find_tasks', { show: 'all_open', employeeName: 'Zoya.*' }]]);
  assert.match(nobody.cards[0].title, /No active employee/);
  const wrongTeam = await run('Tasks in Legal', [['find_tasks', { show: 'all_open', department: 'Legal' }]]);
  assert.ok(wrongTeam.cards[0].options.includes('Sales'));
});

test('reschedule: preview first, only eligible tasks, and one confirmation runs once', async () => {
  await runScan('manual', 'Test'); // Gemini is scripted for commands only, so these have no AI text
  const before_ = await snapshot();
  const command = await run('Reschedule eligible non-critical tasks', [['prepare_reschedule', {}]]);
  assert.equal(command.status, 'waiting');
  assert.equal(await snapshot(), before_);
  assert.deepEqual(command.plan.items.map((i) => i.title.split(':')[0]).sort(), ['Farhan Ali', 'Ishita Sen', 'Vikram Joshi']);
  assert.ok(command.plan.skipped.some((s) => s.title.startsWith('Kabir Shah') && /High priority/.test(s.reason)));
  for (const item of command.plan.items) {
    assert.ok(item.to > item.from && item.to > today());
    assert.ok(![0, 6].includes(new Date(item.to).getUTCDay()));
  }

  // Another HR user, a made-up key, a repeated key and an empty choice are refused.
  const { _id: hrEmployee } = await Employee.create({ code: 'EMP300', name: 'Other HR', department: 'Human Resources' });
  tokens.other = createToken(await User.create({ email: 'other@hragent.example', role: 'HR', employee: hrEmployee }));
  const [first, second, third] = command.plan.items;
  assert.equal((await call('other', 'POST', `/commands/${command._id}/confirm`, { items: [{ key: first.key }] })).status, 404);
  assert.equal((await call('employee', 'POST', `/commands/${command._id}/confirm`, { items: [{ key: first.key }] })).status, 403);
  assert.equal((await confirm(command, [{ key: 'a'.repeat(24) }])).status, 400);
  assert.equal((await confirm(command, [first, first])).status, 400);
  assert.equal((await confirm(command, [])).status, 400);

  // The second task changes after the preview. The third one is not selected.
  await Task.updateOne({ _id: second.key }, { status: 'completed' });
  const both = await Promise.all([confirm(command, [first, second]), confirm(command, [first, second])]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const done = both.find((r) => r.status === 200).command;
  assert.equal(done.status, 'executed');
  assert.deepEqual(done.results.map((r) => r.ok), [true, false]);
  assert.equal((await Task.findById(first.key)).dueDate, first.to);
  assert.equal((await Task.findById(second.key)).dueDate, second.from);
  assert.equal((await Task.findById(third.key)).dueDate, third.from);
  assert.equal(await Recommendation.countDocuments({ task: first.key, status: 'pending' }), 0);
  assert.equal(await History.countDocuments({ event: 'Task rescheduled' }), 1);
  assert.equal(done.events.at(-1).name, 'Execution completed');
});

test('manager reminders: exact facts, one per manager, no repeats, and the manager can read it', async () => {
  const text = 'Prepare reminders for responsible managers';
  const command = await run(text, [['prepare_manager_reminders', {}]]);
  const vikram = command.plan.items.find((i) => i.title.startsWith('Vikram'));
  assert.match(vikram.message, /Rohan Gupta: Submit address proof \(was due on /);
  assert.ok(!vikram.message.includes('Kabir Shah')); // Kabir reports to Meera
  assert.equal(await Notification.countDocuments(), 0);

  // Two previews at the same time must not remind the same manager twice.
  const copy = await run(text, [['prepare_manager_reminders', {}]]);
  const copyItem = copy.plan.items.find((i) => i.title.startsWith('Vikram'));
  const results = await Promise.all([confirm(command, [{ ...vikram, message: 'Edited by HR' }]), confirm(copy, [copyItem])]);
  assert.deepEqual(results.map((r) => r.command.results[0].ok).sort(), [false, true]);
  assert.equal(await Notification.countDocuments({ kind: 'team' }), 1);

  const [note] = (await call('manager', 'GET', '/notifications')).body.notifications;
  assert.equal(note.taskOpen, false); // a team note has no task to mark as done
  assert.equal((await call('manager', 'POST', `/notifications/${note._id}/reply`, { kind: 'done' })).status, 409);

  const again = await run(text, [['prepare_manager_reminders', {}]]);
  assert.ok(again.plan.skipped.some((s) => s.title === 'Vikram Joshi'));

  await Employee.updateMany({}, { $unset: { manager: 1 } });
  const nobody = await run(text, [['prepare_manager_reminders', {}]]);
  assert.equal(nobody.status, 'done');
  assert.match(nobody.cards[0].skipped[0].reason, /No active manager/);
});

test('employee reminders use the reviewed drafts and the normal approval', async () => {
  const none = await run('Remind employees', [['prepare_employee_reminders', {}]]);
  assert.equal(none.cards[0].kind, 'notice');
  await runScan('manual', 'Test');
  await Recommendation.updateMany({}, { message: 'Hi, a reminder from HR.' });
  const command = await run('Remind Rohan', [['prepare_employee_reminders', { employeeName: 'Rohan' }]]);
  assert.equal(command.plan.items.length, 2);
  const { command: done } = await confirm(command);
  assert.ok(done.results.every((r) => r.ok));
  assert.equal(await Recommendation.countDocuments({ status: 'approved', decidedBy: 'Meera Nair' }), 2);
  assert.equal(await Notification.countDocuments(), 2);
});

test('conflicts and the action plan come from the records', async () => {
  const conflicts = await run('Conflicts', [['find_deadline_conflicts', {}]], 'Two people have clashes.');
  assert.deepEqual(conflicts.cards[0].rows.map((r) => r.employee).sort(), ['Ananya Iyer', 'Ishita Sen']);
  await runScan('manual', 'Test');
  const plan = await run('Plan', [['get_action_plan', {}]], 'Start with the late tasks.');
  const order = plan.cards[0].rows.map((r) => ['high', 'medium', 'low'].indexOf(r.priority));
  assert.deepEqual(order, order.toSorted());
  assert.ok(plan.cards[0].rows.some((r) => r.title === 'Review 11 reminder drafts'));
});

test('cancelled and expired previews cannot run', async () => {
  const first = await run('Move', [['prepare_reschedule', {}]]);
  assert.equal((await call('hr', 'POST', `/commands/${first._id}/cancel`)).body.command.status, 'cancelled');
  assert.equal((await confirm(first)).status, 409);
  const second = await run('Move', [['prepare_reschedule', {}]]);
  await Command.updateOne({ _id: second._id }, { plannedAt: new Date(Date.now() - 31 * 60_000) });
  assert.equal((await confirm(second)).status, 409);
  assert.equal((await call('hr', 'GET', '/commands')).body.commands[0].status, 'expired');
  assert.equal(await History.countDocuments({ event: 'Task rescheduled' }), 0);
});

test('Gemini problems are shown, and suggested commands still work', async () => {
  const quota = Object.assign(new Error('secret detail'), { status: 429 });
  const own = await run('What is late in Sales?', quota);
  assert.deepEqual([own.status, own.error], ['failed', 'Gemini rate limit or quota reached.']);
  const suggested = await run('Show all overdue employee tasks', quota);
  assert.equal(suggested.status, 'done');
  assert.equal(suggested.cards[0].kind, 'tasks');
  assert.ok(suggested.events.some((e) => e.name === 'Using the built-in command'));
  const noSummary = await run('Late?', [['find_tasks', { show: 'overdue' }]], quota);
  assert.deepEqual([noSummary.status, noSummary.cards.length, noSummary.summary], ['done', 1, undefined]);
  assert.ok(!JSON.stringify([own, suggested, noSummary]).includes('secret detail'));
});

test('a manager must be another active employee', async () => {
  const [a, b] = await Employee.find().limit(2);
  const patch = (manager) => call('hr', 'PATCH', `/employees/${a._id}`, { manager });
  assert.equal((await patch(String(a._id))).status, 400);
  assert.equal((await patch('x')).status, 400);
  assert.equal((await patch(String(b._id))).status, 200);
  assert.equal((await patch('none')).status, 200);
  assert.equal((await Employee.findById(a._id)).manager, null);
});
