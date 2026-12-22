import { useEffect } from 'react';
import { Bell, Check } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLoad, useTask } from '../lib/hooks.jsx';
import { dateTime, deadline } from '../lib/format.js';
import { Badge, Button, Empty, Loaded, PageHead } from '../components/ui.jsx';

export default function Notifications({ name }) {
  const state = useLoad('/notifications');
  const { reload } = state;
  const [busy, run] = useTask();
  useEffect(() => { const t = setInterval(reload, 15_000); return () => clearInterval(t); }, [reload]);
  const read = (n) => run(n._id, async () => { await api(`/notifications/${n._id}/read`, 'POST'); await reload(); });

  return <>
    <PageHead title={`Hello, ${name.split(' ')[0]}`} text="Reminders from your HR team." />
    <Loaded state={state}>{({ notifications }) => notifications.length ? <div className="stack">{notifications.map((n) => (
      <article key={n._id} className={n.readAt ? 'card' : 'card unread'}>
        <div className="page-head"><div><h2>{n.title}</h2><small className="muted">{dateTime(n.createdAt)} · Deadline {deadline(n.deadline)}</small></div>{!n.readAt && <Badge tone="purple">New</Badge>}</div>
        <p className="message">{n.body}</p>
        <div className="row">{n.readAt ? <small className="muted">Read {dateTime(n.readAt)}</small> : <Button icon={Check} busy={busy === n._id} onClick={() => read(n)}>Mark as read</Button>}</div>
      </article>
    ))}</div> : <Empty icon={Bell} title="No reminders" text="You are all caught up." />}</Loaded>
  </>;
}
