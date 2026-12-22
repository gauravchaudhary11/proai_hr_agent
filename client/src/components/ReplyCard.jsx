import { useState } from 'react';
import { CircleCheck, Send } from 'lucide-react';
import { api } from '../lib/api.js';
import { useTask, useToast } from '../lib/hooks.jsx';
import { dateTime, initials, timing } from '../lib/format.js';
import { Badge, Button } from './ui.jsx';

// An employee's reply that waits for HR.
export default function ReplyCard({ item, onChange }) {
  const { reply, employee } = item;
  const { task } = item.recommendation;
  const isDone = reply.kind === 'done';
  const [writing, setWriting] = useState(!isDone);
  const [answer, setAnswer] = useState('');
  const [busy, run] = useTask();
  const toast = useToast();
  const firstName = employee.name.split(' ')[0];

  // The list reloads even after an error, because a conflict means the reply has changed.
  const send = (action, body, success) => run(action, async () => {
    try { toast(success(await api(`/replies/${item._id}/${action}`, 'POST', body))); } finally { await onChange(); }
  });

  return (
    <article className="rec">
      <div className="rec-top">
        <span className="avatar" aria-hidden="true">{initials(employee.name)}</span>
        <div className="who-is"><strong>{employee.name}</strong><small>{employee.department}</small></div>
        <div className="issue"><strong>{task.title}</strong><small>Replied {dateTime(reply.at)}</small></div>
        <div className="due"><strong>{timing(task.dueDate)}</strong></div>
        <Badge tone={isDone ? 'green' : 'amber'}>{isDone ? 'Says it is done' : 'Needs help'}</Badge>
      </div>
      {reply.note && <p className="message">“{reply.note}”</p>}
      {writing && <label>Answer to {firstName}
        <textarea rows={3} maxLength={500} value={answer} disabled={Boolean(busy)} onChange={(e) => setAnswer(e.target.value)} />
      </label>}
      <div className="row">
        {isDone && <Button variant={writing ? '' : 'primary'} icon={CircleCheck} busy={busy === 'confirm'} disabled={Boolean(busy)}
          onClick={() => send('confirm', undefined, () => 'Confirmed. The task is complete.')}>Confirm done</Button>}
        {writing
          ? <Button variant="primary" icon={Send} busy={busy === 'answer'} disabled={!answer.trim() || Boolean(busy)}
              onClick={() => send('answer', { answer }, ({ email }) => `${firstName} can see your answer in the app. ${email.status === 'sent' ? 'Email sent.' : `No email: ${email.error}`}`)}>Send answer</Button>
          : <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setWriting(true)}>Not done yet</Button>}
      </div>
    </article>
  );
}
