import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { LoaderCircle, SendHorizontal, Sparkles } from 'lucide-react';
import { api, stream } from '../lib/api.js';
import { useLoad, useTask, useToast } from '../lib/hooks.jsx';
import { dateTime } from '../lib/format.js';
import PlanPreview from '../components/PlanPreview.jsx';
import ResultCard from '../components/ResultCard.jsx';
import Timeline from '../components/Timeline.jsx';
import { Badge, Button, Notice, PageHead } from '../components/ui.jsx';

const STATUS = {
  running: ['blue', 'Working'], executing: ['blue', 'Working'], done: ['green', 'Done'], waiting: ['amber', 'Needs approval'],
  executed: ['green', 'Executed'], cancelled: ['grey', 'Cancelled'], expired: ['grey', 'Expired'], failed: ['red', 'Failed']
};
const blank = { cards: [], events: [], results: [] };

export default function CommandCenter() {
  const state = useLoad('/commands');
  const [text, setText] = useState(useLocation().state?.text ?? ''); // a link can fill in a command, HR still presses Run
  const [current, setCurrent] = useState(null);
  const [busy, run] = useTask();
  const toast = useToast();
  const top = useRef();
  const suggestions = state.data?.suggestions ?? [];

  // Each line is a new event, an update of a running event, or the saved command.
  const onLine = ({ event, command }) => setCurrent((old) => {
    if (command) return { ...blank, ...old, ...command };
    const events = old.events.filter((e) => e.id !== event.id);
    return { ...old, events: [...events, event].sort((a, b) => a.id - b.id) };
  });

  const ask = (command) => run('ask', async () => {
    setText(command);
    setCurrent({ ...blank, text: command, status: 'running' });
    top.current.scrollIntoView({ block: 'nearest' });
    try {
      await stream('/commands', { text: command }, onLine);
    } catch (err) {
      setCurrent((old) => ({ ...old, status: 'failed', error: err.message }));
    } finally { await state.reload(); }
  });
  const confirm = (items) => run('confirm', async () => {
    const before = current;
    setCurrent({ ...before, status: 'executing' });
    try {
      const { command } = await stream(`/commands/${before._id}/confirm`, { items }, onLine);
      const failed = command.results.filter((r) => !r.ok).length;
      toast(failed ? `${command.results.length - failed} done, ${failed} not done. See the reasons.` : 'All confirmed actions are done', failed ? 'error' : 'success');
    } catch (err) {
      // The saved record shows what really happened.
      const saved = (await api('/commands').catch(() => null))?.commands.find((c) => c._id === before._id);
      setCurrent(saved ?? before);
      throw err;
    } finally { await state.reload(); }
  });
  const cancel = () => run('cancel', async () => {
    try { setCurrent((await api(`/commands/${current._id}/cancel`, 'POST')).command); toast('Cancelled. Nothing was changed.'); } finally { await state.reload(); }
  });
  const submit = (e) => { e.preventDefault(); if (text.trim().length >= 3) ask(text.trim()); };

  useEffect(() => { document.getElementById('command').focus(); }, []);
  const isWorking = busy === 'ask';

  return <>
    <PageHead title="AI Command Center" text="Give an instruction. The agent works on your real HR records and asks before it changes anything." />
    <form className="card command" onSubmit={submit} ref={top}>
      <div className="command-line"><Sparkles size={20} aria-hidden="true" />
        <input id="command" aria-label="Command" autoComplete="off" maxLength={300} placeholder="For example: show complete details of Rohan" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="primary" icon={SendHorizontal} busy={isWorking} disabled={text.trim().length < 3 || Boolean(busy)}>{isWorking ? 'Working' : 'Run'}</Button></div>
      <div className="chips" role="group" aria-label="Suggested commands">{suggestions.map((s) => <button type="button" key={s} disabled={Boolean(busy)} onClick={() => ask(s)}>{s}</button>)}</div>
    </form>

    {current && <div className="workspace">
      <div className="stack" aria-busy={isWorking}>
        <div className="page-head"><h2>{current.text}</h2><Badge tone={STATUS[current.status][0]}>{STATUS[current.status][1]}</Badge></div>
        {current.summary && <div className="summary"><Sparkles size={16} /><div><small>AI summary</small><p>{current.summary}</p></div></div>}
        {current.error && <Notice tone="red">{current.error}</Notice>}
        {isWorking && !current.cards.length && <div className="card loading" role="status"><LoaderCircle size={20} className="spin" />{current.events.at(-1)?.name ?? 'Sending the command'}</div>}
        {current.cards.map((card, i) => <ResultCard key={i} card={card} text={current.text} busy={Boolean(busy)} ask={ask} />)}
        {current.plan && <PlanPreview key={current._id} command={current} busy={Boolean(busy)} onConfirm={confirm} onCancel={cancel} />}
      </div>
      <Timeline events={current.events} isWorking={isWorking || busy === 'confirm'} />
    </div>}

    {state.error && !state.data && <Notice tone="red">{state.error}</Notice>}
    {state.data?.commands.length > 0 && <section className="card" aria-label="Recent commands"><h2>Recent commands</h2>
      <ul className="recent">{state.data.commands.map((c) => <li key={c._id}><button type="button" disabled={Boolean(busy)} aria-current={c._id === current?._id || undefined} onClick={() => setCurrent(c)}>
        <span>{c.text}</span><small>{dateTime(c.createdAt)}</small><Badge tone={STATUS[c.status][0]}>{STATUS[c.status][1]}</Badge></button></li>)}</ul></section>}
  </>;
}
