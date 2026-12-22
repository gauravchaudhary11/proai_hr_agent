import mongoose from 'mongoose';
import { z } from 'zod';
import { ESCALATE_AFTER_DAYS, MOVABLE_TYPES, TASK_TYPES } from '../constants.js';
import Recommendation from '../models/Recommendation.js';
import { addDays, dayOf, daysBetween, longDate, today } from '../utils/dates.js';
import { getTasksWithOpenReply } from './notificationService.js';
import { findReadyToEscalate, findUnanswered } from './escalationService.js';
import { loadInsights } from './insightService.js';
import { buildPoints, suggestQuestions } from './meetingService.js';
import { loadProfile } from './profileService.js';
import { assess, byPriority, findConflicts, findOpenTasks, findPerson, findRecentTeamNote, Question } from './recordService.js';
import { getOpenReplies } from './replyService.js';

// The only functions Gemini may call. None of them changes a record.
// "find" functions return a card. "prepare" functions return a plan that HR must confirm.
// "facts" is what Gemini sees: first names, tasks and dates. Never email addresses.

const MAX_ROWS = 50;
const MAX_ITEMS = 20;

export const COMMANDS = {
  insights: 'Which department has the most delays?',
  escalate: 'Escalate reminders with no reply',
  managers: 'Prepare reminders for responsible managers',
  employees: 'Prepare reminders for employees with overdue tasks',
  conflicts: 'Identify upcoming deadline conflicts',
  reschedule: 'Reschedule eligible non-critical tasks'
};

const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
const firstName = (person) => person.name.split(' ')[0];
const spoken = (type) => type.replace('_', ' ');

const filters = {
  employeeName: z.string().trim().min(1).max(80).optional().describe('Only this person, as HR wrote the name'),
  department: z.string().trim().min(1).max(60).optional().describe('Only this department'),
  type: z.enum(TASK_TYPES).optional().describe('Only this kind of task')
};

const describeFilters = ({ employeeName, department, type }) =>
  [employeeName, department, type && spoken(type)].filter(Boolean).map((text) => ` for ${text}`).join('');

async function loadTasks(args, timeline) {
  return timeline.step('Retrieving database records', () => findOpenTasks(args),
    (tasks) => `${count(tasks.length, 'open task')} read from MongoDB`);
}

const toRow = (task) => {
  const { priority, isOverdue } = assess(task);
  return {
    employee: task.employee.name, department: task.employee.department,
    task: task.title, type: task.type, dueDate: task.dueDate, status: task.status, priority, isOverdue
  };
};
const toFact = (task) => ({ firstName: firstName(task.employee), task: task.title, type: spoken(task.type), due: task.dueDate });

async function findTasks({ show, withinDays, ...filter }, timeline) {
  const tasks = await loadTasks(filter, timeline);
  const last = addDays(today(), withinDays);
  const rows = await timeline.step('Analyzing pending tasks', () => tasks.filter((task) => {
    if (show === 'overdue') return task.dueDate < today();
    if (show === 'due_soon') return task.dueDate >= today() && task.dueDate <= last;
    return true;
  }).map(toRow).sort(byPriority), (found) => `${found.length} of ${tasks.length} match`);

  const label = { overdue: 'overdue', due_soon: `due in the next ${withinDays} days`, all_open: 'open' }[show];
  const people = new Set(rows.map((row) => row.employee)).size;
  const overdue = rows.filter((row) => row.isOverdue).length;
  timeline.note('Identifying operational issues', `${count(overdue, 'overdue task')}, ${count(rows.filter((row) => row.priority === 'high').length, 'high priority task')}`);
  const title = rows.length ? `${count(rows.length, 'task')} ${label}${describeFilters(filter)}, ${count(people, 'employee')}` : `No tasks are ${label}${describeFilters(filter)}`;
  return {
    card: {
      kind: 'tasks', title, rows: rows.slice(0, MAX_ROWS), total: rows.length,
      next: overdue ? [COMMANDS.managers, COMMANDS.employees, COMMANDS.reschedule] : []
    },
    facts: { title, overdue, tasks: rows.slice(0, 20).map((r) => ({ firstName: r.employee.split(' ')[0], task: r.task, due: r.dueDate, priority: r.priority })) }
  };
}

async function getEmployeeDetails({ employeeName }, timeline) {
  const person = await findPerson(employeeName);
  const profile = await timeline.step('Retrieving database records', () => loadProfile(person),
    (p) => `${count(p.open.length + p.completed.length, 'task')}, ${count(p.reminderCount, 'reminder')} and ${count(p.team.length, 'team member')} read from MongoDB`);
  const rows = await timeline.step('Analyzing pending tasks', () => profile.open.map(toRow).sort(byPriority), (found) => `${count(found.length, 'open task')}, ${profile.completed.length} completed`);
  const overdue = rows.filter((row) => row.isOverdue).length;
  const { waitingReplies } = profile;
  timeline.note('Identifying operational issues', `${count(overdue, 'overdue task')}, ${waitingReplies} waiting for an answer from HR`);

  return {
    card: {
      kind: 'employee', title: person.name, code: person.code, department: person.department, email: person.email,
      manager: person.manager?.name, active: person.active, overdue, rows,
      completed: profile.completed, reminders: profile.reminders, reminderCount: profile.reminderCount, team: profile.team, waitingReplies,
      next: person.active ? [`Prepare me for a meeting with ${person.name}`, ...(overdue ? [`Prepare reminders for ${person.name}`] : [])] : []
    },
    // No email address and no reply text: the reply is private and was written by someone else.
    facts: {
      firstName: firstName(person), department: person.department, active: person.active,
      openTasks: rows.length, overdueTasks: overdue, completedTasks: profile.completed.length,
      // Only what needs action. Gemini mixed up sent, read and answered reminders, so the card shows those.
      ...(waitingReplies && { attention: `${firstName(person)} replied to a reminder and HR has not answered yet` }),
      teamSize: profile.team.length, teamOverdueTasks: profile.team.reduce((sum, member) => sum + member.overdue, 0),
      tasks: rows.slice(0, 20).map((row) => ({ task: row.task, due: row.dueDate, overdue: row.isOverdue }))
    }
  };
}

async function getMeetingBrief({ employeeName }, timeline) {
  const person = await findPerson(employeeName);
  if (!person.active) {
    const title = `${person.name} is not an active employee`;
    return { card: { kind: 'notice', title, detail: 'A meeting brief is only for people who work here now.' }, facts: { title } };
  }
  const profile = await timeline.step('Retrieving database records', () => loadProfile(person),
    (p) => `${count(p.open.length + p.completed.length, 'task')} and ${count(p.reminderCount, 'reminder')} read from MongoDB`);
  const points = await timeline.step('Analyzing pending tasks', () => buildPoints(profile), (found) => `${count(found.length, 'point')} to talk about`);

  // Without points there is nothing to ask about, so Gemini is not called.
  const { questions, byAi, problem } = points.length
    ? await timeline.step('Preparing suggested questions', () => suggestQuestions(firstName(person), points),
      (result) => (result.byAi ? `Gemini wrote ${count(result.questions.length, 'question')}` : `Standard questions used. ${result.problem}`))
    : { questions: [] };
  const title = `Meeting brief: ${person.name}`;
  return {
    card: {
      kind: 'brief', title, detail: `${person.department}, ${longDate(today())}`,
      points: points.map(({ forAi, ...point }) => point), questions, byAi, problem,
      next: [`Show complete details of ${person.name}`]
    },
    facts: { title }
  };
}

async function getInsights(filter, timeline) {
  const data = await timeline.step('Retrieving database records', () => loadInsights(filter),
    (found) => `${count(found.open, 'open task')} in ${count(found.departments.length, 'department')} and ${count(found.reminders.sent, 'reminder')} read from MongoDB`);
  const { open, overdue, averageDaysLate, departments, types, reminders } = data;
  timeline.note('Analyzing pending tasks', `${count(overdue, 'overdue task')}, compared by department and kind of work`);

  // Several departments can share the first place, so all of them are named.
  const first = departments.filter((item) => item.overdue && item.overdue === departments[0].overdue);
  const names = first.map((item) => item.name);
  const headline = names.length ? `Most overdue tasks: ${names.slice(0, 5).join(', ')} (${first[0].overdue}${names.length > 1 ? ' each' : ''})` : 'Nothing is overdue';
  timeline.note('Identifying operational issues', headline);

  const title = `HR insights${describeFilters(filter)}, ${longDate(today())}`;
  return {
    card: {
      kind: 'insights', title, headline, open, overdue, averageDaysLate, departments, types, reminders,
      next: names.length ? [`Show overdue tasks in ${names[0]}`, `Prepare manager reminders for ${names[0]}`] : []
    },
    facts: { headline, openTasks: open, overdueTasks: overdue, averageDaysLate, departments: departments.slice(0, 10), kindsOfWork: types, reminders: { sent: reminders.sent, read: reminders.read, replied: reminders.replied } }
  };
}

async function findDeadlineConflicts(filter, timeline) {
  const tasks = await loadTasks(filter, timeline);
  const conflicts = await timeline.step('Analyzing pending tasks', () => findConflicts(tasks), () => 'Compared the deadlines of each person');
  timeline.note('Identifying operational issues', `${count(conflicts.length, 'person').replace('persons', 'people')} with clashing deadlines`);
  const title = conflicts.length ? `${count(conflicts.length, 'employee')} with deadlines that clash` : 'No upcoming deadline conflicts';
  return {
    card: {
      kind: 'conflicts', title, next: conflicts.length ? ['Reschedule eligible tasks that cause deadline conflicts'] : [],
      rows: conflicts.map((c) => ({ employee: c.employee.name, department: c.employee.department, tasks: c.tasks.map(toRow) }))
    },
    facts: { title, conflicts: conflicts.map((c) => ({ firstName: firstName(c.employee), tasks: c.tasks.map(toFact) })) }
  };
}

// The order is fixed here, not by Gemini: people who wait for HR first, then late work, then what comes next.
async function getActionPlan(args, timeline) {
  const tasks = await loadTasks({}, timeline);
  const [replies, drafts, openKeys, unanswered] = await timeline.step('Retrieving database records', () => Promise.all([
    getOpenReplies(), Recommendation.find({ status: 'pending' }), Recommendation.distinct('task'), findReadyToEscalate()
  ]), ([r, d]) => `${count(r.length, 'employee reply').replace('replys', 'replies')} and ${count(d.length, 'pending draft')} read from MongoDB`);

  const rows = await timeline.step('Analyzing pending tasks', () => {
    const list = [];
    const add = (total, priority, title, detail, action) => { if (total) list.push({ priority, title, detail, ...action }); };
    const names = (items) => [...new Set(items.map((item) => item.employee.name))].slice(0, 4).join(', ');
    const late = tasks.filter((task) => assess(task).isOverdue);
    const urgent = late.filter((task) => assess(task).priority === 'high');
    const soon = tasks.filter((task) => assess(task).daysLeft >= 0 && assess(task).daysLeft <= 2);
    const conflicts = findConflicts(tasks);
    const seen = new Set(openKeys.map(String));
    const unseen = late.filter((task) => !seen.has(String(task._id)));

    add(replies.length, 'high', `Answer ${replies.length === 1 ? '1 employee reply' : `${replies.length} employee replies`}`, names(replies), { link: '/', linkText: 'Open replies' });
    add(unanswered.length, 'high', `Escalate ${count(unanswered.length, 'reminder')} with no reply for ${ESCALATE_AFTER_DAYS} days`, names(unanswered.map((item) => item.task)), { command: COMMANDS.escalate });
    add(urgent.length, 'high', `Follow up on ${count(urgent.length, 'task')} overdue by 7 days or more`, names(urgent), { command: COMMANDS.managers });
    add(drafts.length, 'medium', `Review ${count(drafts.length, 'reminder draft')}`, 'Nothing is sent until you approve it', { link: '/', linkText: 'Review drafts' });
    add(unseen.length, 'medium', `Run a scan for ${count(unseen.length, 'overdue task')} without a draft`, names(unseen), { link: '/', linkText: 'Open dashboard' });
    add(soon.length, 'medium', `Check ${count(soon.length, 'task')} due within 2 days`, names(soon), { command: 'Show tasks due in the next 2 days' });
    add(conflicts.length, 'low', `Look at clashing deadlines of ${count(conflicts.length, 'employee')}`, names(conflicts), { command: COMMANDS.conflicts });
    return list;
  }, (list) => `Ordered ${count(list.length, 'action')} by urgency`);

  const title = rows.length ? `Action plan for ${longDate(today())}` : 'Nothing needs action today';
  return { card: { kind: 'actions', title, rows }, facts: { title, actions: rows.map(({ priority, title: action }) => ({ priority, action })) } };
}

// Uses the drafts that the scan already wrote and checked. Approving goes through the normal approval code.
async function prepareEmployeeReminders(filter, timeline) {
  const tasks = await loadTasks(filter, timeline);
  const drafts = await timeline.step('Retrieving database records',
    () => Recommendation.find({ status: 'pending', task: { $in: tasks.map((task) => task._id) } }).populate('employee').sort('deadline'),
    (found) => `${count(found.length, 'pending reminder draft')} read from MongoDB`);
  const withReply = await getTasksWithOpenReply();
  const overdue = drafts.filter((rec) => rec.deadline < today());
  const chosen = overdue.length ? overdue : drafts;
  timeline.note('Identifying operational issues', `${count(overdue.length, 'draft')} for overdue tasks`);

  if (!drafts.length) {
    const title = `There are no reminder drafts${describeFilters(filter)}`;
    return { card: { kind: 'notice', title, detail: 'Run the AI scan on the dashboard first. It writes a checked draft for every issue.', link: '/', linkText: 'Open dashboard' }, facts: { title } };
  }
  const items = []; const skipped = [];
  for (const rec of chosen) {
    const title = `${rec.employee.name}: ${rec.taskTitle}`;
    if (withReply.has(String(rec.task))) skipped.push({ title, reason: 'The employee already replied. Answer the reply first.' });
    else if (!rec.message) skipped.push({ title, reason: 'No AI text yet. Run the scan again.' });
    else items.push({ key: rec._id, title, detail: `${rec.issue}, deadline ${longDate(rec.deadline)}`, message: rec.message });
  }
  return toPlan('employee_reminders', `Send ${count(Math.min(items.length, MAX_ITEMS), 'reminder')} to employees`, items, skipped, timeline);
}

async function prepareManagerReminders(filter, timeline) {
  const tasks = await loadTasks(filter, timeline);
  const late = await timeline.step('Analyzing pending tasks', () => tasks.filter((task) => task.dueDate < today()), (found) => `${count(found.length, 'overdue task')} found`);
  const { items, skipped } = await groupByManager(late, timeline, (manager, team) => {
    const lines = team.map((task) => `- ${task.employee.name}: ${task.title} (was due on ${longDate(task.dueDate)})`);
    return {
      detail: `${count(team.length, 'overdue task')} in the team`,
      message: `Hi ${firstName(manager)},\n\nThese tasks in your team are overdue:\n${lines.join('\n')}\n\nPlease check whether something is blocking them.\n\nHR Team`
    };
  });
  return toPlan('manager_reminders', `Send ${count(Math.min(items.length, MAX_ITEMS), 'reminder')} to managers`, items, skipped, timeline);
}

// One item for each manager. "write" returns the text, which code builds from the records, so every name and date is exact.
async function groupByManager(tasks, timeline, write) {
  const items = []; const skipped = [];
  const teams = Map.groupBy(tasks, (task) => (task.employee.manager?.active ? String(task.employee.manager._id) : 'none'));
  timeline.note('Identifying operational issues', `${count([...teams.keys()].filter((id) => id !== 'none').length, 'manager')} responsible for overdue tasks`);

  for (const [managerId, team] of teams) {
    if (managerId === 'none') {
      skipped.push(...team.map((task) => ({ title: `${task.employee.name}: ${task.title}`, reason: 'No active manager is set. Add one on the Employees page.' })));
      continue;
    }
    const { manager } = team[0].employee;
    if (await findRecentTeamNote(managerId)) {
      skipped.push({ title: manager.name, reason: 'This manager was reminded in the last 3 days.' });
      continue;
    }
    items.push({
      key: new mongoose.Types.ObjectId(), // also blocks sending this item twice
      managerId, deadline: team[0].dueDate,
      tasks: team.map((task) => ({ id: task._id, dueDate: task.dueDate })),
      title: `${manager.name}, ${manager.department}`, ...write(manager, team)
    });
  }
  return { items, skipped };
}

// The employee was reminded, but did not reply and the task is still late. Then the manager can help.
async function prepareEscalations(filter, timeline) {
  const found = await timeline.step('Retrieving database records', () => findUnanswered(filter),
    (list) => `${count(list.length, 'overdue task')} with no reply ${ESCALATE_AFTER_DAYS} days after the reminder`);
  if (!found.length) {
    const title = `Nothing to escalate${describeFilters(filter)}`;
    return { card: { kind: 'notice', title, detail: `A task is escalated when it is overdue and its last reminder got no reply for ${ESCALATE_AFTER_DAYS} days.` }, facts: { title } };
  }
  const byTask = new Map(found.map((item) => [String(item.task._id), item]));
  const sentDay = (item) => dayOf(item.sentAt);

  const { items, skipped } = await groupByManager(found.map((item) => item.task), timeline, (manager, team) => {
    const reminders = team.map((task) => byTask.get(String(task._id)));
    const lines = reminders.map((item) => `- ${item.task.employee.name}: ${item.task.title} (was due on ${longDate(item.task.dueDate)}, reminded on ${longDate(sentDay(item))})`);
    return {
      reminderIds: reminders.map((item) => item.reminderId),
      detail: `${count(team.length, 'reminder')} without a reply`,
      // Only HR sees who opened the reminder. The manager does not need it.
      notes: reminders.map((item) => `${item.task.employee.name}: ${item.task.title}. Reminded ${count(daysBetween(sentDay(item), today()), 'day')} ago, ${item.readAt ? 'read' : 'not read'}, no reply.`),
      message: `Hi ${firstName(manager)},\n\nHR sent reminders about these overdue tasks and has no reply yet:\n${lines.join('\n')}\n\nThere may be a good reason. Please speak with them and tell HR if something is blocking the work.\n\nHR Team`
    };
  });
  return toPlan('escalations', `Send ${count(Math.min(items.length, MAX_ITEMS), 'escalation')} to managers`, items, skipped, timeline);
}

async function prepareReschedule({ moveByDays, onlyConflicts, ...filter }, timeline) {
  const tasks = await loadTasks(filter, timeline);
  const withReply = await getTasksWithOpenReply();
  const items = []; const skipped = [];
  await timeline.step('Analyzing pending tasks', () => {
    const inScope = onlyConflicts
      ? findConflicts(tasks).flatMap((conflict) => conflict.tasks)
      : tasks.filter((task) => assess(task).daysLeft <= 7);
    for (const task of inScope) {
      const title = `${task.employee.name}: ${task.title}`;
      const reason = whyNotMovable(task, withReply);
      if (reason) skipped.push({ title, reason });
      else items.push({ key: task._id, title, detail: `${spoken(task.type)}, ${assess(task).priority} priority`, from: task.dueDate, to: newDeadline(task.dueDate, moveByDays) });
    }
  }, () => `${count(items.length, 'task')} can move, ${skipped.length} must keep the deadline`);
  return toPlan('reschedule', `Move ${count(Math.min(items.length, MAX_ITEMS), 'deadline')} by about ${count(moveByDays, 'day')}`, items, skipped, timeline);
}

function whyNotMovable(task, withReply) {
  if (!MOVABLE_TYPES.includes(task.type)) return `A ${spoken(task.type)} task always keeps its deadline.`;
  if (assess(task).priority === 'high') return 'High priority: overdue by 7 days or more.';
  if (withReply.has(String(task._id))) return 'The employee already replied. Answer the reply first.';
  return null;
}

// Counted from today when the task is already late. Never on a weekend.
function newDeadline(dueDate, days) {
  let date = addDays(dueDate < today() ? today() : dueDate, days);
  while ([0, 6].includes(new Date(date).getUTCDay())) date = addDays(date, 1);
  return date;
}

function toPlan(action, title, items, skipped, timeline) {
  if (items.length > MAX_ITEMS) skipped.push({ title: `${items.length - MAX_ITEMS} more`, reason: `One command handles up to ${MAX_ITEMS}. Run it again for the rest.` });
  const chosen = items.slice(0, MAX_ITEMS);
  timeline.note('Preparing recommended actions', `${count(chosen.length, 'action')} prepared, ${skipped.length} left out`);
  if (!chosen.length) {
    const empty = 'Nothing to prepare for this command';
    return { card: { kind: 'notice', title: empty, detail: skipped.length ? 'These records were left out:' : 'No matching records need this action.', skipped }, facts: { title: empty, leftOut: skipped.length } };
  }
  return { plan: { action, title, items: chosen, skipped }, facts: { title } };
}

const askUser = ({ question, options }) => { throw new Question(question, options); };
const notSupported = () => ({
  card: { kind: 'notice', title: 'I cannot do that here', detail: 'I work with employee details, tasks, deadlines and reminders in this app. Salary, leave and attendance are not stored here. Try one of the suggested commands.' },
  facts: { title: 'not supported' }
});

const FUNCTIONS = {
  find_tasks: {
    description: 'Show open employee tasks. Use type "onboarding" with show "all_open" for incomplete onboarding.',
    schema: z.strictObject({
      show: z.enum(['overdue', 'due_soon', 'all_open']).describe('overdue: the deadline has passed. due_soon: due in the coming days. all_open: every task that is not completed'),
      withinDays: z.number().int().min(1).max(60).default(7).describe('Only for due_soon'),
      ...filters
    }),
    run: findTasks
  },
  get_employee_details: {
    description: 'Show everything stored about one employee: profile, manager, tasks, reminders, replies and team. Use it for "details of", "tell me about" or "poori detail". Salary, leave, attendance and phone numbers are not stored: use not_supported for those.',
    schema: z.strictObject({ employeeName: z.string().trim().min(1).max(80).describe('The name or employee code, as HR wrote it') }),
    run: getEmployeeDetails
  },
  get_meeting_brief: {
    description: 'Prepare HR for a meeting, call or one-to-one with one employee: what to talk about and what to ask. It does not schedule a meeting.',
    schema: z.strictObject({ employeeName: z.string().trim().min(1).max(80).describe('The name or employee code, as HR wrote it') }),
    run: getMeetingBrief
  },
  get_insights: {
    description: 'Compare departments and kinds of work: overdue tasks, average delay, and how many reminders were read or answered. Use it for "which department", trends, reports and overall performance, not for a list of tasks.',
    schema: z.strictObject({ department: filters.department }),
    run: getInsights
  },
  find_deadline_conflicts: {
    description: 'Find employees who have several open tasks due close to each other.',
    schema: z.strictObject(filters), run: findDeadlineConflicts
  },
  get_action_plan: {
    description: 'List what HR should do today, most urgent first.',
    schema: z.strictObject({}), run: getActionPlan
  },
  prepare_employee_reminders: {
    description: 'Prepare reminders to the employees themselves, about their own tasks.',
    schema: z.strictObject(filters), run: prepareEmployeeReminders
  },
  prepare_manager_reminders: {
    description: 'Prepare one reminder for each manager whose team has overdue tasks. The filters select the employees in the team.',
    schema: z.strictObject(filters), run: prepareManagerReminders
  },
  prepare_escalations: {
    description: 'Prepare messages to managers about employees who were already reminded and did not reply. Use it for "escalate", "no reply" or "ignored reminders".',
    schema: z.strictObject(filters), run: prepareEscalations
  },
  prepare_reschedule: {
    description: 'Prepare later deadlines for tasks that may be moved. The app decides which tasks are eligible.',
    schema: z.strictObject({
      moveByDays: z.number().int().min(1).max(30).default(7).describe('How many days later, only if HR says so'),
      onlyConflicts: z.boolean().default(false).describe('true when HR wants to fix deadline conflicts'),
      ...filters
    }),
    run: prepareReschedule
  },
  ask_user: {
    description: 'Ask HR one short question when the command is unclear.',
    schema: z.strictObject({
      question: z.string().trim().min(5).max(200),
      options: z.array(z.string().trim().min(1).max(100)).max(4).default([]).describe('Complete commands that HR can choose from')
    }),
    run: askUser
  },
  not_supported: {
    description: 'The command has nothing to do with employees, their tasks, deadlines or reminders, or asks for something no function can do.',
    schema: z.strictObject({}), run: notSupported
  }
};

export const declarations = Object.entries(FUNCTIONS).map(([name, { description, schema }]) => {
  const { $schema, ...parametersJsonSchema } = z.toJSONSchema(schema, { io: 'input' });
  return { name, description, parametersJsonSchema };
});

export const findFunction = (name) => (Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : null);

// Buttons on the cards use these exact words, so they also work without Gemini.
const BUILT_IN = [
  [/^show complete details of (.{1,80})$/i, (employeeName) => ({ name: 'get_employee_details', args: { employeeName } })],
  [/^prepare me for a meeting with (.{1,80})$/i, (employeeName) => ({ name: 'get_meeting_brief', args: { employeeName } })],
  [/^show overdue tasks in (.{1,60})$/i, (department) => ({ name: 'find_tasks', args: { show: 'overdue', department } })],
  [/^prepare manager reminders for (.{1,60})$/i, (department) => ({ name: 'prepare_manager_reminders', args: { department } })]
];

export function findBuiltIn(text) {
  for (const [pattern, build] of BUILT_IN) {
    const found = text.match(pattern);
    if (found) return build(found[1]);
  }
  return SUGGESTIONS.find((item) => item.text === text);
}

// The buttons in the Command Center. If Gemini is down, these exact commands still work with fixed arguments.
export const SUGGESTIONS = [
  { text: 'Show all overdue employee tasks', name: 'find_tasks', args: { show: 'overdue' } },
  { text: 'Find employees with incomplete onboarding', name: 'find_tasks', args: { show: 'all_open', type: 'onboarding' } },
  { text: COMMANDS.insights, name: 'get_insights', args: {} },
  { text: COMMANDS.managers, name: 'prepare_manager_reminders', args: {} },
  { text: COMMANDS.escalate, name: 'prepare_escalations', args: {} },
  { text: COMMANDS.conflicts, name: 'find_deadline_conflicts', args: {} },
  { text: "Generate today's HR action plan", name: 'get_action_plan', args: {} },
  { text: COMMANDS.reschedule, name: 'prepare_reschedule', args: {} }
];
