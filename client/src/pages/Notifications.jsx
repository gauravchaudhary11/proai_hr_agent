import { useEffect } from 'react';
import { Bell } from 'lucide-react';
import { useLoad } from '../lib/hooks.jsx';
import ReminderCard from '../components/ReminderCard.jsx';
import { Empty, Loaded, PageHead } from '../components/ui.jsx';

export default function Notifications({ name }) {
  const state = useLoad('/notifications');
  const { reload } = state;
  useEffect(() => { const t = setInterval(reload, 15_000); return () => clearInterval(t); }, [reload]);

  return <>
    <PageHead title={`Hello, ${name.split(' ')[0]}`} text="Reminders from your HR team. Tell HR when something is done or when you need help." />
    <Loaded state={state}>{({ notifications }) => notifications.length
      ? <div className="stack">{notifications.map((n) => <ReminderCard key={n._id} item={n} onChange={reload} />)}</div>
      : <Empty icon={Bell} title="No reminders" text="You are all caught up." />}</Loaded>
  </>;
}
