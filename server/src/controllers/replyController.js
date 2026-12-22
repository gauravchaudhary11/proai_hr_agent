import { answerReply, confirmDone, getOpenReplies } from '../services/replyService.js';

export async function getReplies(req, res) {
  res.json({ replies: await getOpenReplies() });
}

export async function confirm(req, res) {
  await confirmDone(req.params.id, req.user.employee.name);
  res.json({ ok: true });
}

export async function answer(req, res) {
  const email = await answerReply(req.params.id, req.body.answer, req.user.employee.name);
  res.json({ email });
}
