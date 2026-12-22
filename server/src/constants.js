export const ROLES = { HR: 'HR', EMPLOYEE: 'EMPLOYEE' };
export const TASK_TYPES = ['onboarding', 'document', 'performance_review', 'training'];
export const TASK_STATUSES = ['pending', 'in_progress', 'completed'];
export const PRIORITIES = ['high', 'medium', 'low'];

// Detection rules.
// startDaysBefore: how many days before the deadline an open task becomes an issue. -1 means only when overdue.
// impact: why the task matters. Gemini may use only this reason, so it does not invent consequences.
export const RULES = {
  onboarding: {
    issue: 'Incomplete onboarding',
    startDaysBefore: 3,
    impact: 'Open onboarding steps slow down a new joiner settling into the role.'
  },
  document: {
    issue: 'Pending document submission',
    startDaysBefore: 3,
    impact: 'HR cannot complete the employee record until the document arrives.'
  },
  performance_review: {
    issue: 'Upcoming performance review',
    startDaysBefore: 14,
    impact: 'Preparing in time leads to a more useful review discussion.'
  },
  training: {
    issue: 'Overdue training',
    startDaysBefore: -1,
    impact: 'The assigned training stays incomplete and the team cannot be marked as fully trained.'
  }
};

// After HR decides, the same task is not suggested again for this many days.
export const WAIT_DAYS = { approved: 3, dismissed: 7 };

// Assumptions for the time saved estimate. The dashboard shows them next to the number.
export const ASSUMED_MINUTES = { finding: 3, reminder: 5 };
