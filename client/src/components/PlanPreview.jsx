import { useState } from 'react';
import { ArrowRight, CircleCheck, CircleX, ShieldCheck } from 'lucide-react';
import { deadline, plural } from '../lib/format.js';
import { Skipped } from './ResultCard.jsx';
import { Badge, Button, Notice } from './ui.jsx';

const EFFECT = {
  reschedule: 'The deadlines below will change, and open reminder drafts for these tasks will close. Employees are not notified.',
  employee_reminders: 'Each employee gets the message in the app, and by email if an address is saved and email is connected.',
  escalations: 'These employees were reminded and did not reply. Each manager gets the message in the app, and by email if an address is saved and email is connected.',
  manager_reminders: 'Each manager gets the message in the app, and by email if an address is saved and email is connected.'
};

// The execution preview. Nothing runs until HR confirms.
export default function PlanPreview({ command, busy, onConfirm, onCancel }) {
  const { plan, status, results } = command;
  const [left, setLeft] = useState([]); // keys that HR unticked
  const [messages, setMessages] = useState({});
  const isOpen = status === 'waiting';
  const chosen = plan.items.filter((item) => !left.includes(item.key));
  const messageOf = (item) => messages[item.key] ?? item.message;
  const toggle = (key) => setLeft((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  const hasEmpty = chosen.some((item) => item.message && !messageOf(item).trim());
  const buttonText = {
    reschedule: `Confirm and move ${plural(chosen.length, 'deadline')}`,
    escalations: `Confirm and send ${plural(chosen.length, 'escalation')}`
  }[plan.action] ?? `Confirm and send ${plural(chosen.length, 'reminder')}`;

  return (
    <section className="card plan">
      <div className="page-head"><h2><ShieldCheck size={17} /> {plan.title}</h2>
        {isOpen ? <Badge tone="amber">Needs your approval</Badge> : status === 'cancelled' ? <Badge>Cancelled</Badge> : status === 'expired' ? <Badge>Expired</Badge> : status === 'executing' && <Badge tone="blue">Running</Badge>}</div>
      {isOpen && <p className="muted">{EFFECT[plan.action]}</p>}
      <ul className="plan-items">{plan.items.map((item) => {
        const result = results.find((r) => r.key === item.key);
        return <li key={item.key}>
          {isOpen && <input type="checkbox" aria-label={`Include ${item.title}`} checked={!left.includes(item.key)} disabled={busy} onChange={() => toggle(item.key)} />}
          <div>
            <strong>{item.title}</strong><small>{item.detail}</small>
            {item.notes && <ul className="notes">{item.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
            {item.to && <p className="change"><span>{deadline(item.from)}</span><ArrowRight size={15} /><strong>{deadline(item.to)}</strong></p>}
            {item.message && (isOpen
              ? <details><summary>Read or edit the message</summary><textarea rows={8} maxLength={2000} aria-label={`Message for ${item.title}`} value={messageOf(item)} disabled={busy} onChange={(e) => setMessages({ ...messages, [item.key]: e.target.value })} /></details>
              : null)}
            {result && <p className={result.ok ? 'result ok' : 'result bad'}>{result.ok ? <CircleCheck size={16} /> : <CircleX size={16} />}{result.detail}</p>}
            {!result && ['executed', 'failed'].includes(status) && <p className="muted">Not selected by HR</p>}
          </div>
        </li>;
      })}</ul>
      <Skipped items={plan.skipped} />
      {status === 'expired' && <Notice>This preview is older than 30 minutes. Run the command again to get current records.</Notice>}
      {isOpen && <div className="row">
        <Button variant="primary" icon={CircleCheck} busy={busy} disabled={!chosen.length || hasEmpty}
          onClick={() => onConfirm(chosen.map((item) => ({ key: item.key, ...(item.message && { message: messageOf(item) }) })))}>
          {buttonText}</Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>}
    </section>
  );
}
