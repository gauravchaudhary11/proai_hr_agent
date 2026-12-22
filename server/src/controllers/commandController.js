import { cancelPlan, claimPlan, executePlan, getCommands, runCommand } from '../services/commandService.js';

export async function listCommands(req, res) {
  res.json(await getCommands(req.user));
}

export async function createCommand(req, res) {
  await stream(res, (send) => runCommand(req.user, req.body.text, send));
}

export async function confirmCommand(req, res) {
  const command = await claimPlan(req.user, req.params.id, req.body.items); // problems here are normal HTTP errors
  await stream(res, (send) => executePlan(req.user, command, req.body.items, send));
}

export async function cancelCommand(req, res) {
  res.json({ command: await cancelPlan(req.user, req.params.id) });
}

// Sends one JSON object per line while the work runs, so the browser shows each step as it happens.
// If the browser disconnects, the work still finishes and is saved.
async function stream(res, work) {
  res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
  const send = (data) => { if (!res.destroyed) res.write(`${JSON.stringify(data)}\n`); };
  try {
    send({ command: await work(send) });
  } catch (err) {
    console.error(err);
    send({ error: { message: 'Something went wrong. Check the action history.' } });
  }
  res.end();
}
