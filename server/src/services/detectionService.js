import { RULES } from '../constants.js';
import { daysBetween, today } from '../utils/dates.js';

// Decides whether a task is an issue. Plain rules, no AI.
export function detectIssue(task, currentDay = today()) {
  if (task.status === 'completed') return null;

  const rule = RULES[task.type];
  const daysLeft = daysBetween(currentDay, task.dueDate);
  if (daysLeft > rule.startDaysBefore) return null;

  const daysOverdue = daysLeft < 0 ? -daysLeft : 0;

  let priority = 'low';
  if (daysOverdue >= 7) priority = 'high';
  else if (daysOverdue > 0 || daysLeft <= 2) priority = 'medium';

  let issue = rule.issue;
  if (task.type === 'performance_review' && daysOverdue > 0) issue = 'Overdue performance review';

  return { issue, priority, daysOverdue, deadline: task.dueDate };
}
