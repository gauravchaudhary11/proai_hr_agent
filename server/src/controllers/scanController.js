import { runScan } from '../services/scanService.js';

export async function startScan(req, res) {
  const run = await runScan('manual', req.user.employee.name);
  res.status(201).json({ run });
}
