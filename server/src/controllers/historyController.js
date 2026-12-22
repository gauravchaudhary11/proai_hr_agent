import History from '../models/History.js';

export async function getHistory(req, res) {
  const events = await History.find().sort('-createdAt').limit(100);
  res.json({ events });
}
