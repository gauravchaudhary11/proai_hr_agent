import { useState } from 'react';
import { Check, CircleCheck, LifeBuoy, Send } from 'lucide-react';
import { api } from '../lib/api.js';
import { useTask, useToast } from '../lib/hooks.jsx';
import { dateTime, deadline } from '../lib/format.js';
import { Badge, Button } from './ui.jsx';

// One reminder on the employee's page, with the reply to HR.
export default function ReminderCard({ item, onChange }) {
  const [form, setForm] = useState(null); // null, 'done' or 'help'
  const [note, setNote] = useState('');
  const [busy, run] = useTask();
  const toast = useToast();
  const { reply } = item;
  const waiting = reply?.open && item.taskOpen;

  const send = (path, body, success) => run(path, async () => {
    try { await api(`/notifications/${item._id}/${path}`, 'POST', body); if (success) toast(success); setForm(null); setNote(''); } finally { await onChange(); }
  });

  return (
    <article className={item.readAt ? 'card' : 'card unread'}>
      <div className="page-head">
        <div><h2>{item.title}</h2><small className="muted">{dateTime(item.createdAt)} · Deadline {deadline(item.deadline)}</small></div>
        {!item.taskOpen && item.kind !== 'team' ? <Badge tone="green">Task completed</Badge>
          : waiting ? <Badge tone="amber">Waiting for HR</Badge>
          : reply?.answer ? <Badge tone="blue">HR answered</Badge>
          : !item.readAt && <Badge tone="purple">New</Badge>}
      </div>
      <p className="message">{item.body}</p>

      {reply?.kind && <div className="thread">
        <div><h3>You, {dateTime(reply.at)}</h3><p className="message">{reply.kind === 'done' ? 'This is done.' : 'I need help.'} {reply.note}</p></div>
        {reply.answer && <div><h3>{reply.answeredBy} (HR), {dateTime(reply.answeredAt)}</h3><p className="message">{reply.answer}</p></div>}
      </div>}

      {form ? <>
        <label>{form === 'done' ? 'Note for HR (optional)' : 'What do you need help with?'}
          <textarea autoFocus rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row">
          <Button variant="primary" icon={Send} busy={busy === 'reply'} disabled={form === 'help' && !note.trim()}
            onClick={() => send('reply', { kind: form, note }, form === 'done' ? 'Sent. HR will confirm it.' : 'Sent. HR will answer here.')}>Send to HR</Button>
          <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setForm(null)}>Cancel</Button>
        </div>
      </> : (
        <div className="row">
          {item.taskOpen && !(waiting && reply.kind === 'done') && <Button variant="primary" icon={CircleCheck} onClick={() => setForm('done')}>I have done this</Button>}
          {item.taskOpen && !waiting && <Button icon={LifeBuoy} onClick={() => setForm('help')}>I need help</Button>}
          {item.readAt ? <small className="muted">Read {dateTime(item.readAt)}</small>
            : <Button variant="ghost" icon={Check} busy={busy === 'read'} onClick={() => send('read')}>Mark as read</Button>}
        </div>
      )}
    </article>
  );
}
