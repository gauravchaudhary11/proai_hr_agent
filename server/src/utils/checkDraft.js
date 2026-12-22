// Zod checks the structure of the AI response. This checks the facts.
// Returns the problem as text, or null when the draft is fine.
export function checkDraft(draft, facts) {
  const { message } = draft;
  const everything = `${message} ${draft.urgencyReason} ${draft.recommendedAction}`;
  const isOverdue = facts.timing.includes('overdue');

  if (!message.includes(facts.firstName)) return 'does not address the right employee';
  if (!message.includes(facts.dueSentence)) return 'does not state the correct deadline';
  if (/\[.*\]|\{\{|https?:/.test(message)) return 'contains a placeholder or link';
  if (/whatsapp|slack|\bsms\b|\bportal\b/i.test(everything)) return 'mentions a channel that this app does not have';

  // HR may approve the draft some days later, so a number of days would be wrong by then.
  if (/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) days?\b/i.test(everything)) return 'counts days, which will soon be out of date';

  const saysNotLate = /due (today|tomorrow|soon|in \d+)|deadline is (today|tomorrow)|upcoming/i.test(everything);
  const saysLate = /was due|was scheduled|(?<!not |not yet )overdue|deadline has passed/i.test(everything);
  if (isOverdue && saysNotLate) return 'describes an overdue task as not overdue';
  if (!isOverdue && saysLate) return 'describes a task as overdue when it is not';
  return null;
}
