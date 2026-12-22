const day = { day: 'numeric', month: 'short', year: 'numeric' };
export const deadline = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...day, timeZone: 'UTC' });
export const dateTime = (v) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const minutes = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
export const initials = (name) => name.split(' ').map((p) => p[0]).slice(0, 2).join('');
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const timing = (iso) => {
  const n = Math.round((Date.parse(iso) - Date.parse(todayIso())) / 86_400_000);
  if (n < 0) return `${plural(-n, 'day')} overdue`;
  return n === 0 ? 'Due today' : `Due in ${plural(n, 'day')}`;
};
export const TYPE = { onboarding: 'Onboarding', document: 'Document', performance_review: 'Performance review', training: 'Training' };
export const STATUS = { pending: 'Pending', in_progress: 'In progress', completed: 'Completed' };
export const PRIORITY = { high: ['red', 'High'], medium: ['amber', 'Medium'], low: ['blue', 'Low'] };
