import { config } from '../config.js';
import { ASSUMED_MINUTES } from '../constants.js';
import Employee from '../models/Employee.js';
import Recommendation from '../models/Recommendation.js';
import ScanRun from '../models/ScanRun.js';
import Task from '../models/Task.js';
import { findReadyToEscalate } from '../services/escalationService.js';
import { getNextScan } from '../services/schedulerService.js';
import { today } from '../utils/dates.js';

export async function getDashboard(req, res) {
  const activeIds = await Employee.distinct('_id', { active: true });
  const notCompleted = { status: { $ne: 'completed' }, employee: { $in: activeIds } };

  const employees = activeIds.length;
  const openTasks = await Task.countDocuments(notCompleted);
  const overdueTasks = await Task.countDocuments({ ...notCompleted, dueDate: { $lt: today() } });

  const found = await Recommendation.countDocuments();
  const pending = await Recommendation.countDocuments({ status: 'pending' });
  const approved = await Recommendation.countDocuments({ status: 'approved' });
  const dismissed = await Recommendation.countDocuments({ status: 'dismissed' });
  const edited = await Recommendation.countDocuments({ status: 'approved', edited: true });
  const aiWritten = await Recommendation.countDocuments({ aiStatus: 'done' });
  const lastScan = await ScanRun.findOne().sort('-createdAt');

  const escalations = (await findReadyToEscalate()).length;

  const minutes = found * ASSUMED_MINUTES.finding + approved * ASSUMED_MINUTES.reminder;

  res.json({
    employees, openTasks, overdueTasks, pending, approved, dismissed, edited, aiWritten, escalations,
    lastScan, nextScan: getNextScan(), outsideSchedule: Boolean(config.cronSecret),
    timeSaved: { minutes, assumed: ASSUMED_MINUTES }
  });
}
