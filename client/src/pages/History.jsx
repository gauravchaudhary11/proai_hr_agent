import { useState } from 'react';
import { History as HistoryIcon } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLoad, useTask, useToast } from '../lib/hooks.jsx';
import { dateTime } from '../lib/format.js';
import { Badge, Button, Empty, Loaded, PageHead, Tabs } from '../components/ui.jsx';

const EMAIL = { sent: 'Email sent', failed: 'Email failed', off: 'No email', sending: 'Sending email' };
const RESULT = { approved: ['green', 'Approved'], dismissed: ['grey', 'Dismissed'], closed: ['blue', 'Closed by system'] };

export default function History() {
  const [tab, setTab] = useState('actions');
  return <>
    <PageHead title="Action history" text="Who decided what, and when."><Tabs value={tab} onChange={setTab} options={[['actions', 'Actions'], ['log', 'Activity log']]} /></PageHead>
    {tab === 'actions' ? <Actions /> : <Log />}
  </>;
}

function Actions() {
  const state = useLoad('/recommendations/handled');
  const [busy, run] = useTask();
  const toast = useToast();
  const resend = (id) => run(id, async () => {
    try {
      const { email } = await api(`/recommendations/${id}/email`, 'POST');
      toast(email.status === 'sent' ? 'Email sent' : email.error, email.status === 'sent' ? 'success' : 'error');
    } finally { await state.reload(); }
  });
  return <Loaded state={state}>{({ items }) => items.length ? (
    <div className="card scroll"><table>
      <thead><tr><th>Employee</th><th>Issue</th><th>Decision</th><th>Reminder</th><th>When</th></tr></thead>
      <tbody>{items.map((i) => <tr key={i._id}>
        <td><strong>{i.employee.name}</strong><small>{i.employee.department}</small></td>
        <td>{i.issue}<small>{i.taskTitle}</small></td>
        <td><Badge tone={RESULT[i.status][0]}>{RESULT[i.status][1]}</Badge><small>{i.decidedBy ? `By ${i.decidedBy}` : i.note}{i.decidedBy && i.note ? `. ${i.note}` : ''}</small></td>
        <td className="wide">{i.status === 'approved' ? <><details><summary>{i.edited ? 'Edited by HR' : 'AI draft, unchanged'}</summary><p className="message">{i.message}</p></details><small>{i.readAt ? `Read ${dateTime(i.readAt)}` : 'In the app, not read yet'}</small><small>{EMAIL[i.emailStatus]}{i.emailError ? `: ${i.emailError}` : ''}</small>{i.emailStatus !== 'sent' && <Button variant="ghost" busy={busy === i._id} disabled={Boolean(busy)} onClick={() => resend(i._id)}>Send email</Button>}</> : <span className="muted">Not sent</span>}</td>
        <td className="nowrap">{dateTime(i.decidedAt)}</td>
      </tr>)}</tbody></table></div>
  ) : <Empty icon={HistoryIcon} title="No actions yet" text="Approved and dismissed recommendations will appear here." />}</Loaded>;
}

function Log() {
  const state = useLoad('/history');
  return <Loaded state={state}>{({ events }) => events.length ? (
    <div className="card scroll"><table><thead><tr><th>When</th><th>Who</th><th>Event</th><th>Detail</th></tr></thead>
      <tbody>{events.map((e) => <tr key={e._id}><td className="nowrap">{dateTime(e.createdAt)}</td><td>{e.actor}</td><td><strong>{e.event}</strong></td><td>{e.detail}</td></tr>)}</tbody></table></div>
  ) : <Empty icon={HistoryIcon} title="No activity yet" text="Run a scan to start the log." />}</Loaded>;
}
