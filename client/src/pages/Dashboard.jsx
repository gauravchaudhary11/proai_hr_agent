import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, Radar } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLoad, useTask, useToast } from '../lib/hooks.jsx';
import { PRIORITY, dateTime, minutes, plural } from '../lib/format.js';
import RecommendationCard from '../components/RecommendationCard.jsx';
import ReplyCard from '../components/ReplyCard.jsx';
import { Button, Empty, Loaded, Notice, PageHead, Tabs } from '../components/ui.jsx';

const Stat = ({ label, value, note }) => <div className="stat"><span>{label}</span><strong>{value}</strong><small>{note}</small></div>;

export default function Dashboard({ aiConfigured, emailConfigured }) {
  const dash = useLoad('/dashboard');
  const recs = useLoad('/recommendations');
  const inbox = useLoad('/replies');
  const [filter, setFilter] = useState('all');
  const [busy, run] = useTask();
  const toast = useToast();
  const refresh = () => Promise.all([dash.reload(), recs.reload(), inbox.reload()]);

  const scan = () => run('scan', async () => {
    const { run: r } = await api('/scan', 'POST');
    const drafts = r.aiWritten ? `, ${plural(r.aiWritten, 'AI draft')} written` : '';
    toast(r.created || r.aiWritten ? `Scan complete: ${plural(r.created, 'new recommendation')}${drafts}` : 'Scan complete: nothing new to act on');
    await refresh();
  });
  const last = dash.data?.lastScan;

  return <>
    <PageHead title="HR action dashboard" text="Issues found in employee tasks, with the next step ready for your approval.">
      <Button variant="primary" icon={Radar} busy={busy === 'scan'} onClick={scan}>{busy === 'scan' ? 'Checking tasks and writing drafts' : 'Run AI Scan'}</Button>
    </PageHead>

    {!aiConfigured && <Notice><strong>Gemini is not connected.</strong> Add GEMINI_API_KEY to server/.env and restart the server. Issues are still detected, but no AI text is written.</Notice>}

    {!emailConfigured && <Notice><strong>Email is not connected.</strong> Approved reminders appear only inside this app. Add BREVO_API_KEY and EMAIL_FROM on the server to send email too.</Notice>}

    <Loaded state={dash}>{(d) => <>
      <div className="stats">
        <Stat label="Employees monitored" value={d.employees} note={plural(d.openTasks, 'open task')} />
        <Stat label="Overdue tasks" value={d.overdueTasks} note={`${d.openTasks - d.overdueTasks} pending and on time`} />
        <Stat label="AI recommendations" value={d.aiWritten} note={`${d.pending} open for review`} />
        <Stat label="Approved actions" value={d.approved} note={`${d.edited} edited first, ${d.dismissed} dismissed`} />
        <Stat label="Estimated time saved" value={minutes(d.timeSaved.minutes)} note={`Assumes ${d.timeSaved.assumed.finding} min per issue found, ${d.timeSaved.assumed.reminder} min per reminder sent`} />
      </div>
      <p className="scan-line">
        {last ? `Last scan ${dateTime(last.createdAt)} (${last.trigger === 'schedule' ? 'automatic' : 'manual'}): ${last.tasksChecked} open tasks checked, ${plural(last.issues, 'issue')}, ${last.created} new, ${last.skipped} skipped because they are already being handled.` : 'No scan has been run yet.'}
        {d.nextScan ? ` Next automatic scan ${dateTime(d.nextScan)}.` : d.outsideSchedule ? ' Automatic scans are started by the outside scheduler.' : ' Automatic scan is off.'}
      </p>
      {d.escalations > 0 && <Notice><strong>{plural(d.escalations, 'reminder')} got no reply for 3 days or more.</strong> The tasks are still overdue. <Link to="/command" state={{ text: 'Escalate reminders with no reply' }}>Prepare an escalation to the manager</Link></Notice>}
      {last?.aiError && aiConfigured && <Notice>{last.aiError}</Notice>}
    </>}</Loaded>

    <Loaded state={inbox}>{({ replies }) => replies.length > 0 && <section className="stack" aria-label="Employee replies">
      <h2>Employee replies ({replies.length})</h2>
      {replies.map((item) => <ReplyCard key={`${item._id}-${item.reply.kind}`} item={item} onChange={refresh} />)}
    </section>}</Loaded>

    <Loaded state={recs}>{({ items }) => {
      const shown = filter === 'all' ? items : items.filter((i) => i.priority === filter);
      const count = (p) => items.filter((i) => i.priority === p).length;
      return <section className="stack" aria-label="Recommendations">
        <div className="page-head"><h2>To review</h2>
          {items.length > 0 && <Tabs value={filter} onChange={setFilter} options={[['all', `All ${items.length}`], ...Object.entries(PRIORITY).map(([k, [, label]]) => [k, `${label} ${count(k)}`])]} />}
        </div>
        {shown.map((item, i) => <RecommendationCard key={item._id} item={item} startOpen={i === 0 && filter === 'all'} onChange={refresh} />)}
        {!items.length && <Empty icon={last ? CircleCheck : Radar} title={last ? 'Nothing left to review' : 'Ready for the first scan'}
          text={last ? 'New issues will appear after the next scan.' : 'The scan checks every open task for overdue work and upcoming reviews.'}>{last && <Link to="/history">See action history</Link>}</Empty>}
        {items.length > 0 && !shown.length && <Empty title="No recommendations with this priority" />}
      </section>;
    }}</Loaded>
  </>;
}
