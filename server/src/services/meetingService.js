import { dayOf, daysBetween, longDate, today } from '../utils/dates.js';
import { AiError, writeQuestions } from './geminiService.js';
import { byPriority, assess } from './recordService.js';

const LOOK_AHEAD_DAYS = 14;
const MAX_TASKS = 5;
const days = (count) => `${count} day${count === 1 ? '' : 's'}`;

// What to talk about. Every point comes from the records. "forAi" is what Gemini may see: never the text of a reply.
export function buildPoints({ open, completed, reminders, team }) {
  const points = [];
  const add = (tone, title, detail, forAi = `${title}: ${detail}`) => points.push({ tone, title, detail, forAi });
  const tasks = open.map((task) => ({ ...task, ...assess(task) })).sort(byPriority);

  for (const reply of reminders.filter((item) => item.reply?.open)) {
    const task = reply.title.replace('Reminder: ', '');
    const said = reply.reply.kind === 'help' ? 'Asked for help' : 'Says this is done';
    add('amber', `${said}: ${task}`, reply.reply.note ? `"${reply.reply.note}"` : 'HR has not answered yet', `${said}: ${task}`);
  }
  for (const task of tasks.filter((item) => item.isOverdue).slice(0, MAX_TASKS)) {
    // Reminders are sorted, so the first one is the latest.
    const reminder = reminders.find((item) => item.title === `Reminder: ${task.title}`);
    const waiting = reminder && !reminder.reply ? `. Reminded ${days(daysBetween(dayOf(reminder.sentAt), today()))} ago, no reply yet` : '';
    add('red', task.title, `${days(-task.daysLeft)} overdue, ${task.status.replace('_', ' ')}${waiting}`);
  }
  for (const task of tasks.filter((item) => item.daysLeft >= 0 && item.daysLeft <= LOOK_AHEAD_DAYS).slice(0, MAX_TASKS)) {
    add('blue', task.title, `Due on ${longDate(task.dueDate)}`);
  }
  const teamOverdue = team.reduce((sum, member) => sum + member.overdue, 0);
  if (teamOverdue) add('red', 'Overdue tasks in the team', `${teamOverdue} in a team of ${team.length}`);
  if (completed.length) add('green', 'Completed work', completed.slice(0, MAX_TASKS).map((item) => item.task).join(', '));
  return points;
}

// Private topics never belong in this meeting, even if Gemini suggests one.
const PRIVATE = /\b(health|sick|illness|medical|pregnan\w*|famil\w+|marri\w+|religio\w+|salary|age|he|she|his|her)\b|https?:/i;

// Used when Gemini has no usable answer. The screen says that these are not written by AI.
function standardQuestions(points) {
  const list = [];
  const late = points.find((point) => point.tone === 'red');
  if (points.some((point) => point.tone === 'amber')) list.push('You replied to a reminder. What do you need from HR?');
  if (late) list.push(`What is blocking "${late.title}"?`, 'Which date is realistic for you?');
  return [...list, 'What support would help you most right now?'].slice(0, 3);
}

export async function suggestQuestions(firstName, points) {
  const facts = { firstName, points: points.map((point) => point.forAi) };
  try {
    const known = new Set(JSON.stringify(facts).match(/\d+/g)?.map(Number));
    const isSafe = (text) => text.endsWith('?') && !PRIVATE.test(text) && (text.match(/\d+/g) ?? []).every((number) => known.has(Number(number)));
    const questions = (await writeQuestions(facts)).filter(isSafe).slice(0, 4);
    if (questions.length) return { questions, byAi: true };
    return { questions: standardQuestions(points), byAi: false, problem: 'The AI questions did not pass the check.' };
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    return { questions: standardQuestions(points), byAi: false, problem: err.message };
  }
}
