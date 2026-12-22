import { useEffect, useId, useState } from 'react';
import { ArrowRight, Send, Sparkles } from 'lucide-react';
import { api } from '../lib/api.js';
import { useTask, useToast } from '../lib/hooks.jsx';
import { PRIORITY, deadline, initials, timing } from '../lib/format.js';
import { Badge, Button } from './ui.jsx';

export default function RecommendationCard({ item, startOpen, onChange }) {
  const [open, setOpen] = useState(startOpen);
  const [message, setMessage] = useState(item.message);
  const [dismissing, setDismissing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, run] = useTask();
  const toast = useToast();
  const panelId = useId();
  const [tone, label] = PRIORITY[item.priority];
  const firstName = item.employee.name.split(' ')[0];
  const url = `/recommendations/${item._id}`;

  useEffect(() => setMessage(item.message), [item.message]);

  // The list reloads even after an error, because a conflict means the record has changed.
  const send = (name, method, path, body, success) => run(name, async () => {
    try { const result = await api(url + path, method, body); toast(typeof success === 'function' ? success(result) : success); } finally { await onChange(); }
  });

  return (
    <article className={`rec ${tone}`}>
      <div className="rec-top">
        <span className="avatar" aria-hidden="true">{initials(item.employee.name)}</span>
        <div className="who-is"><strong>{item.employee.name}</strong><small>{item.employee.department}</small></div>
        <div className="issue"><strong>{item.issue}</strong><small>{item.taskTitle}{item.reminderNumber > 1 ? ` · Follow-up ${item.reminderNumber}` : ''}</small></div>
        <div className="due"><strong>{timing(item.deadline)}</strong><small>Deadline {deadline(item.deadline)}</small></div>
        <Badge tone={tone}>{label} priority</Badge>
      </div>

      {item.aiStatus === 'done' ? (
        <div className="why">
          <div><h3><Sparkles size={14} /> Why it matters</h3><p>{item.reason}</p></div>
          <div><h3><ArrowRight size={14} /> Recommended action</h3><p>{item.recommendedAction}</p></div>
        </div>
      ) : <p className="muted">{item.aiError?.startsWith('The AI draft') ? item.aiError : 'No AI text for this issue.'} {item.message ? '' : 'Write the reminder yourself, or scan again to retry.'}</p>}

      {open && (
        <div id={panelId} className="editor">
          <label>Reminder to {firstName} {item.edited ? '(edited by HR)' : item.aiStatus === 'done' ? '(AI draft, edit if needed)' : ''}
            <textarea rows={7} maxLength={2000} value={message} disabled={Boolean(busy)} onChange={(e) => setMessage(e.target.value)} />
          </label>
        </div>
      )}
      {dismissing ? (
        <div className="row">
          <input className="grow" autoFocus aria-label="Reason for dismissing (optional)" placeholder="Reason (optional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="danger" busy={busy === 'dismiss'} onClick={() => send('dismiss', 'POST', '/dismiss', { note }, 'Dismissed. It will not come back for 7 days.')}>Dismiss</Button>
          <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setDismissing(false)}>Cancel</Button>
        </div>
      ) : (
        <div className="row">
          {open
            ? <Button variant="primary" icon={Send} busy={busy === 'approve'} disabled={!message.trim() || Boolean(busy)}
                onClick={() => send('approve', 'POST', '/approve', { message }, ({ email }) => `Approved. ${firstName} has a new in-app notification. ${email.status === 'sent' ? 'Email sent.' : `No email: ${email.error}`}`)}>Approve and notify {firstName}</Button>
            : <Button variant="primary" aria-expanded="false" onClick={() => setOpen(true)}>Review reminder</Button>}
          {open && message.trim() !== item.message && (
            <Button busy={busy === 'save'} disabled={!message.trim() || Boolean(busy)} onClick={() => send('save', 'PATCH', '', { message }, 'Draft saved')}>Save draft</Button>
          )}
          <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setDismissing(true)}>Dismiss</Button>
          {open && <Button variant="ghost" aria-expanded="true" aria-controls={panelId} disabled={Boolean(busy)} onClick={() => setOpen(false)}>Close</Button>}
        </div>
      )}
    </article>
  );
}
