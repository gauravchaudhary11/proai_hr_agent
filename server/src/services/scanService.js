import { PRIORITIES, RULES, WAIT_DAYS } from '../constants.js';
import Recommendation from '../models/Recommendation.js';
import ScanRun from '../models/ScanRun.js';
import Task from '../models/Task.js';
import { AppError } from '../utils/AppError.js';
import { checkDraft } from '../utils/checkDraft.js';
import { daysAgo, daysBetween, longDate, today } from '../utils/dates.js';
import { detectIssue } from './detectionService.js';
import { AiError, writeReminders } from './geminiService.js';
import { addHistory } from './historyService.js';
import { finishApprovals, getTasksWithOpenReply } from './notificationService.js';

const TASKS_PER_CALL = 4;
const MAX_DRAFTS = 20;
let isRunning = false;

export async function runScan(trigger, actor) {
  if (isRunning) throw new AppError(409, 'A scan is already running.');
  isRunning = true;
  try {
    await finishApprovals();
    const closed = await closeOldRecommendations();

    // Step 1: find issues with rules
    const openTasks = await Task.find({ status: { $ne: 'completed' } }).populate('employee');
    const tasks = openTasks.filter((task) => task.employee.active);
    const waitingForHr = await getTasksWithOpenReply();
    let issues = 0;
    let created = 0;
    for (const task of tasks) {
      const issue = detectIssue(task);
      if (!issue) continue;
      issues += 1;
      if (waitingForHr.has(String(task._id))) continue; // the employee replied, so HR answers first
      if (await createRecommendation(task, issue)) created += 1;
    }

    // Step 2: let Gemini write the text
    const ai = await writeAiText();

    const run = await ScanRun.create({
      trigger, tasksChecked: tasks.length, issues, created, skipped: issues - created, closed, ...ai
    });
    await addHistory(actor, trigger === 'manual' ? 'Manual scan' : 'Automatic scan',
      `${tasks.length} open tasks checked, ${issues} issues, ${created} new recommendations`);
    return run;
  } finally {
    isRunning = false;
  }
}

// Returns false when the task already has an open or recent recommendation.
async function createRecommendation(task, issue) {
  // A changed deadline is a new case, so only the same deadline counts.
  const previous = await Recommendation.find({ task: task._id, deadline: issue.deadline });
  const isDuplicate = previous.some((rec) => {
    if (rec.status === 'pending') return true;
    const waitDays = WAIT_DAYS[rec.status];
    return waitDays && rec.decidedAt > daysAgo(waitDays);
  });
  if (isDuplicate) return false;

  await Recommendation.create({
    ...issue,
    employee: task.employee._id,
    task: task._id,
    taskTitle: task.title,
    reminderNumber: previous.filter((rec) => rec.status === 'approved').length + 1,
    openKey: String(task._id)
  });
  return true;
}

// Closes recommendations when the task was completed or its deadline changed.
async function closeOldRecommendations() {
  const pending = await Recommendation.find({ status: 'pending' }).populate('task');
  let closed = 0;
  for (const rec of pending) {
    const issue = rec.task && detectIssue(rec.task);
    if (issue && issue.deadline === rec.deadline) {
      await Recommendation.updateOne({ _id: rec._id, status: 'pending' }, issue); // refresh days overdue and priority
      if (rec.daysOverdue === 0 && issue.daysOverdue > 0) await clearOldDraft(rec._id);
    } else {
      await closeRecommendations({ _id: rec._id }, 'The task was completed or rescheduled');
      closed += 1;
    }
  }
  return closed;
}

// The draft says "is due on", but the deadline has passed since then. Gemini writes a new one in this scan.
function clearOldDraft(id) {
  return Recommendation.updateOne({ _id: id, status: 'pending', edited: false }, {
    $set: { aiStatus: 'waiting', message: '' },
    $unset: { reason: 1, recommendedAction: 1, aiMessage: 1, aiError: 1 }
  });
}

export function closeRecommendations(filter, note) {
  return Recommendation.updateMany(
    { ...filter, status: 'pending' },
    { $set: { status: 'closed', note, decidedAt: new Date() }, $unset: { openKey: 1 } }
  );
}

// Writes text for every pending recommendation that has none, including ones that failed in an earlier scan.
async function writeAiText() {
  const waiting = await Recommendation.find({ status: 'pending', aiStatus: { $ne: 'done' }, edited: false }).populate('task employee');
  waiting.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));

  const groups = [];
  for (let i = 0; i < Math.min(waiting.length, MAX_DRAFTS); i += TASKS_PER_CALL) {
    groups.push(waiting.slice(i, Math.min(i + TASKS_PER_CALL, MAX_DRAFTS)));
  }
  const results = await Promise.all(groups.map((group) => writeGroup(group)));

  const aiWritten = results.reduce((total, result) => total + result.written, 0);
  let aiError = results.find((result) => result.error)?.error;
  if (!aiError && waiting.length > MAX_DRAFTS) aiError = `Only ${MAX_DRAFTS} drafts are written per scan. Scan again for the rest.`;
  return { aiWritten, aiMissing: waiting.length - aiWritten, aiError };
}

async function writeGroup(recommendations, isRetry = false) {
  const facts = recommendations.map((rec, index) => buildFacts(rec, `T${index + 1}`));
  let drafts;
  try {
    drafts = await writeReminders(facts);
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    await Promise.all(recommendations.map((rec) => saveFailure(rec, err.message)));
    return { written: 0, error: err.message };
  }

  let written = 0;
  const failed = [];
  for (const [index, rec] of recommendations.entries()) {
    const draft = drafts.find((item) => item.key === facts[index].key);
    const problem = draft ? checkDraft(draft, facts[index]) : 'is missing';
    if (problem) {
      failed.push(rec);
      await saveFailure(rec, `The AI draft was not used because it ${problem}.`);
    } else {
      await saveDraft(rec, draft);
      written += 1;
    }
  }
  if (!failed.length) return { written };
  if (isRetry) return { written, error: 'Some AI drafts failed the fact check and were not used.' };

  const retry = await writeGroup(failed, true);
  return { written: written + retry.written, error: retry.error };
}

const days = (count) => (count === 1 ? '1 day' : `${count} days`);

// Only these facts are sent to Gemini.
function buildFacts(rec, key) {
  const { task, employee } = rec;
  const daysLeft = daysBetween(today(), rec.deadline);
  const isOverdue = rec.daysOverdue > 0;
  return {
    key,
    firstName: employee.name.split(' ')[0],
    issue: rec.issue,
    taskStatus: task.status.replace('_', ' '),
    // The deadline sentence is written here, not by Gemini, so the date and the tense are always right.
    dueSentence: `Your task "${rec.taskTitle}" ${isOverdue ? 'was' : 'is'} due on ${longDate(rec.deadline)}.`,
    timing: isOverdue ? `${days(rec.daysOverdue)} overdue` : `due in ${days(daysLeft)}`,
    impact: RULES[task.type].impact,
    priority: rec.priority,
    reminderNumber: rec.reminderNumber
  };
}

function saveDraft(rec, draft) {
  // Greeting and sign-off go on their own lines.
  const message = draft.message.replace(/^(Hi [^,]+,)\s*/, '$1\n\n').replace(/\s*HR Team\.?$/, '\n\nHR Team');
  // "edited: false" protects text that HR wrote while the scan was running.
  return Recommendation.updateOne({ _id: rec._id, status: 'pending', edited: false }, {
    $set: { aiStatus: 'done', reason: draft.urgencyReason, recommendedAction: draft.recommendedAction, message, aiMessage: message },
    $unset: { aiError: 1 }
  });
}

function saveFailure(rec, aiError) {
  return Recommendation.updateOne({ _id: rec._id }, { aiStatus: 'failed', aiError });
}
