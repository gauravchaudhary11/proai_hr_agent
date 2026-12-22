import { PLAN_MINUTES } from '../constants.js';
import Command from '../models/Command.js';
import { AppError } from '../utils/AppError.js';
import { createTimeline } from '../utils/timeline.js';
import { ACTIONS } from './commandActions.js';
import { declarations, findFunction, SUGGESTIONS } from './commandFunctions.js';
import { AiError, chooseFunctions } from './geminiService.js';
import { addHistory } from './historyService.js';
import { Question } from './recordService.js';

const MAX_ROUNDS = 3;
const minutesAgo = (count) => new Date(Date.now() - count * 60_000);

// Step 1: understand the command, read records, and stop at a preview. This part never changes HR data.
export async function runCommand(user, text, send) {
  const command = await Command.create({ user: user._id, text });
  send({ command: { _id: command._id, text, status: 'running' } });
  const timeline = createTimeline(command.events, (event) => send({ event }));
  try {
    await askAndRun(command, timeline, send);
    command.status = command.plan ? 'waiting' : 'done';
    if (command.plan) {
      command.plannedAt = new Date();
      timeline.note('Awaiting HR approval', 'Nothing has been changed yet', 'waiting');
    }
  } catch (err) {
    fail(command, err);
  }
  await save(command);
  await addHistory(user.employee.name, 'Command', `"${text}": ${command.error || command.plan?.title || command.cards[0]?.title}`);
  return command;
}

async function askAndRun(command, timeline, send) {
  const contents = [{ role: 'user', parts: [{ text: command.text }] }];
  const facts = [];
  for (let round = 1; round <= MAX_ROUNDS; round += 1) {
    let answer;
    try {
      answer = await timeline.step(round === 1 ? 'Understanding user command' : 'Checking the results',
        () => chooseFunctions(contents, declarations, round === 1),
        ({ calls }) => (calls.length ? `Gemini chose ${calls.map((call) => call.name).join(', ')}` : 'Gemini wrote a short summary'));
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      if (command.cards.length) { // the records are already found, only the summary is missing
        const event = Object.assign(command.events.at(-1), { status: 'skipped', detail: `No AI summary: ${err.message} The records are complete without it.` });
        send({ event });
        return;
      }
      const suggestion = SUGGESTIONS.find((item) => item.text === command.text);
      if (!suggestion) throw err;
      timeline.note('Using the built-in command', 'Gemini is not available, so the fixed function for this suggested command runs');
      await callFunction(command, suggestion, timeline);
      return;
    }

    if (!answer.calls.length) {
      command.summary = checkSummary(answer.text, [command.text, facts]);
      return;
    }
    const responses = [];
    for (const call of answer.calls) {
      const response = await callFunction(command, call, timeline);
      facts.push(response);
      responses.push({ functionResponse: { id: call.id, name: call.name, response } });
    }
    send({ command: { cards: command.cards } }); // show the records now, before the summary

    // A preview or a question needs HR now, so Gemini does not continue.
    const needsHr = command.plan || command.cards.some((card) => card.kind === 'question' || card.kind === 'notice');
    if (needsHr) return;
    contents.push(answer.message, { role: 'user', parts: responses });
  }
  if (!command.cards.length) throw new AppError(422, 'This command could not be turned into an HR action. Try one of the suggested commands.');
}

// Runs one function that Gemini asked for, if it exists and the arguments are valid. Returns what Gemini may see.
async function callFunction(command, { name, args }, timeline) {
  const fn = findFunction(name);
  if (!fn) {
    timeline.note('Calling authorized backend function', `Refused "${String(name).slice(0, 40)}": it is not on the list`, 'failed');
    return { error: 'This function does not exist.' };
  }
  const parsed = fn.schema.safeParse(args ?? {});
  if (!parsed.success) {
    timeline.note('Calling authorized backend function', `${name}: the arguments were not valid`, 'failed');
    return { error: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') };
  }
  if (command.plan && name.startsWith('prepare_')) return { error: 'Only one preview per command. HR must handle the first one.' };

  const stated = Object.entries(args ?? {}).map(([key, value]) => `${key}: ${value}`).join(', ');
  timeline.note('Calling authorized backend function', stated && !['ask_user'].includes(name) ? `${name} (${stated})` : name);
  try {
    const { card, plan, facts } = await fn.run(parsed.data, timeline);
    if (card) command.cards.push(card);
    if (plan) command.plan = plan;
    return facts;
  } catch (err) {
    if (!(err instanceof Question)) throw err;
    command.cards.push({ kind: 'question', title: err.message, options: err.options });
    return { question: err.message };
  }
}

// Numbers that are not in the records are the most likely mistake, so such a summary is not shown.
function checkSummary(text, sources) {
  const known = new Set(JSON.stringify(sources).match(/\d+/g)?.map(Number));
  const isTrue = (text.match(/\d+/g) ?? []).every((number) => known.has(Number(number)));
  return isTrue ? text.slice(0, 500) : undefined;
}

// Step 2: HR confirmed. Changing the status in one step means two clicks can never run the plan twice.
export async function claimPlan(user, id, choices) {
  const command = await Command.findOne({ _id: id, user: user._id });
  if (!command) throw new AppError(404, 'Command not found.');
  const chosen = command.plan?.items.filter((item) => choices.some((choice) => choice.key === String(item.key))) ?? [];
  if (chosen.length !== choices.length) throw new AppError(400, 'The selection does not match the preview.');

  const claimed = await Command.findOneAndUpdate(
    { _id: id, status: 'waiting', plannedAt: { $gt: minutesAgo(PLAN_MINUTES) } }, { status: 'executing' }, { returnDocument: 'after' }
  );
  if (!claimed) throw new AppError(409, 'This preview was already handled or has expired. Run the command again.');
  return claimed;
}

// Plans run one after another, so two plans at the same moment cannot both remind the same person.
let lastRun = Promise.resolve();
export function executePlan(...args) {
  const run = lastRun.then(() => execute(...args));
  lastRun = run.catch(() => {});
  return run;
}

async function execute(user, command, choices, send) {
  const timeline = createTimeline(command.events, (event) => send({ event }));
  const actor = user.employee.name;
  timeline.note('HR approved', `${actor} confirmed ${choices.length} of ${command.plan.items.length}`);
  const run = ACTIONS[command.plan.action];

  for (const choice of choices) {
    const item = command.plan.items.find((planned) => String(planned.key) === choice.key);
    try {
      const detail = await timeline.step(item.title, () => run(item, actor, choice.message), (text) => text);
      command.results.push({ key: choice.key, title: item.title, ok: true, detail });
    } catch (err) {
      if (!(err instanceof AppError)) console.error(err);
      command.results.push({ key: choice.key, title: item.title, ok: false, detail: err instanceof AppError ? err.message : 'Something went wrong. Nothing was changed for this item.' });
    }
    await save(command);
  }

  const done = command.results.filter((result) => result.ok).length;
  const failed = command.results.length - done;
  command.status = done ? 'executed' : 'failed';
  if (!done) command.error = 'No action was completed. See the reasons below.';
  timeline.note(done ? 'Execution completed' : 'Execution failed', `${done} done, ${failed} not done`, done ? 'done' : 'failed');
  await save(command);
  await addHistory(actor, 'Command executed', `${command.plan.title}: ${done} done, ${failed} not done`);
  return command;
}

export async function cancelPlan(user, id) {
  const command = await Command.findOneAndUpdate({ _id: id, user: user._id, status: 'waiting' }, {
    $set: { status: 'cancelled' },
    $push: { events: { id: 1000, name: 'Cancelled by HR', status: 'done', detail: 'Nothing was changed', at: new Date() } }
  }, { returnDocument: 'after' });
  if (!command) throw new AppError(409, 'This preview was already handled.');
  await addHistory(user.employee.name, 'Command cancelled', command.plan.title);
  return command;
}

export async function getCommands(user) {
  // Tidy up: old previews, and commands that a server restart interrupted.
  await Command.updateMany({ user: user._id, status: 'waiting', plannedAt: { $lt: minutesAgo(PLAN_MINUTES) } }, { status: 'expired' });
  await Command.updateMany({ user: user._id, status: { $in: ['running', 'executing'] }, updatedAt: { $lt: minutesAgo(5) } },
    { status: 'failed', error: 'The server stopped during this command. Check the action history before you run it again.' });
  const commands = await Command.find({ user: user._id }).sort('-createdAt').limit(8);
  return { commands, suggestions: SUGGESTIONS.map((item) => item.text) };
}

function fail(command, err) {
  const isSafe = err instanceof AppError || err instanceof AiError;
  if (!isSafe) console.error(err);
  command.status = 'failed';
  command.error = isSafe ? err.message : 'Something went wrong. Nothing was changed.';
}

function save(command) {
  ['events', 'cards', 'plan', 'results'].forEach((path) => command.markModified(path));
  return command.save();
}
