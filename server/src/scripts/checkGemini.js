import { config } from '../config.js';
import { writeReminders } from '../services/geminiService.js';
import { checkDraft } from '../utils/checkDraft.js';

const issue = {
  key: 'T1', firstName: 'Rohan', issue: 'Pending document submission', taskStatus: 'pending', dueSentence: 'Your task "Submit address proof" was due on 18 December 2026.', timing: '4 days overdue',
  impact: 'HR cannot complete the employee record until the document arrives.', priority: 'medium', reminderNumber: 1
};
try {
  const [item] = await writeReminders([issue]);
  console.log(`Gemini works with ${config.gemini.model}.`, item, `Fact check: ${checkDraft(item, issue) || 'passed'}`);
} catch (err) {
  console.error('Gemini check failed:', err.message);
  process.exitCode = 1;
}
