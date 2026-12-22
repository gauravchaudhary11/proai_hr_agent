import cron from 'node-cron';
import { config } from '../config.js';
import { runScan } from './scanService.js';

let job = null;

export function startScheduler() {
  if (!config.scanCron) return;
  job = cron.schedule(config.scanCron, async () => {
    try {
      const run = await runScan('schedule', 'Scheduler');
      console.log(`Automatic scan: ${run.issues} issues, ${run.created} new`);
    } catch (err) {
      console.error('Automatic scan failed:', err.message);
    }
  }, { timezone: config.timeZone });
}

export const getNextScan = () => (job ? job.getNextRun() : null);
