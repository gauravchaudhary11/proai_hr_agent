import { Link } from 'react-router-dom';
import { ArrowRight, ChartColumn, CircleHelp, Copy, Info, MessagesSquare, UserRound } from 'lucide-react';
import { PRIORITY, STATUS, TYPE, dateTime, deadline, plural, timing } from '../lib/format.js';
import { useToast } from '../lib/hooks.jsx';
import { Badge, Button } from './ui.jsx';

const Priority = ({ value }) => <Badge tone={PRIORITY[value][0]}>{PRIORITY[value][1]}</Badge>;

function TaskTable({ rows, showEmployee = true }) {
  return <div className="table-wrap"><table>
    <thead><tr>{showEmployee && <th>Employee</th>}<th>Task</th><th>Deadline</th><th>Status</th><th>Priority</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={`${row.employee}${row.type}${row.task}`}>
      {showEmployee && <td><strong>{row.employee}</strong><small>{row.department}</small></td>}
      <td>{row.task}<small>{TYPE[row.type]}</small></td>
      <td className="nowrap">{deadline(row.dueDate)}<small className={row.isOverdue ? 'late' : ''}>{timing(row.dueDate)}</small></td>
      <td className="nowrap">{STATUS[row.status]}</td><td><Priority value={row.priority} /></td>
    </tr>)}</tbody></table></div>;
}

export const Skipped = ({ items }) => items?.length > 0 && (
  <details className="skipped"><summary>{items.length} left out, and why</summary>
    <ul>{items.map((item) => <li key={item.title}><strong>{item.title}</strong> {item.reason}</li>)}</ul></details>
);

const REPLY = { done: 'Replied: I have done this', help: 'Replied: I need help' };

// Everything stored about one employee.
function EmployeeCard({ card, next }) {
  const facts = [['Department', card.department], ['Manager', card.manager ?? 'Not set'], ['Email', card.email ?? 'Not set'], ['Code', card.code]];
  return <section className="card profile">
    <div className="page-head"><h2><UserRound size={17} /> {card.title}</h2><Badge tone={card.active ? 'green' : 'grey'}>{card.active ? 'Active' : 'Inactive'}</Badge></div>
    <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>

    <h3>Tasks <small>{card.rows.length} open, {card.overdue} overdue, {card.completed.length} completed</small></h3>
    {card.rows.length > 0 && <TaskTable rows={card.rows} showEmployee={false} />}
    {card.completed.length > 0 && <p className="muted">Completed: {card.completed.map((item) => item.task).join(', ')}</p>}

    <h3>Reminders <small>{card.reminderCount ? `${card.reminderCount} sent${card.reminderCount > card.reminders.length ? `, latest ${card.reminders.length} shown` : ''}` : 'None sent yet'}</small></h3>
    {card.reminders.length > 0 && <ul>{card.reminders.map((item) => <li key={item.sentAt + item.title}>
      <strong>{item.title}</strong><small>Sent {dateTime(item.sentAt)}, {item.readAt ? `read ${dateTime(item.readAt)}` : 'not read yet'}</small>
      {item.reply && <p>{REPLY[item.reply.kind]}{item.reply.note && `: "${item.reply.note}"`} {item.reply.open && <Badge tone="amber">Waiting for HR</Badge>}</p>}
      {item.reply?.answer && <p className="muted">HR answered: {item.reply.answer}</p>}</li>)}</ul>}

    {card.team.length > 0 && <><h3>Team <small>{plural(card.team.length, 'person').replace('persons', 'people')}</small></h3>
      <ul>{card.team.map((member) => <li key={member.name + member.department} className="member"><span>{member.name} <small>{member.department}</small></span>
        <span className={member.overdue ? 'late' : 'muted'}>{member.overdue ? plural(member.overdue, 'overdue task') : 'Nothing overdue'}</span></li>)}</ul></>}
    {card.waitingReplies > 0 && <div className="row"><Link className="btn" to="/">Answer the reply <ArrowRight size={15} /></Link></div>}
    {next}</section>;
}

// The bar repeats the number next to it, so the table is complete without it.
function DelayTable({ name, rows }) {
  const most = Math.max(...rows.map((row) => row.overdue), 1);
  return <div className="table-wrap"><table className="delays">
    <thead><tr><th>{name}</th><th>Overdue</th><th>Open</th><th>Average delay</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.label}>
      <td><strong>{row.label}</strong>{row.note && <small>{row.note}</small>}</td>
      <td><span className="bar"><b>{row.overdue}</b><span className="track" aria-hidden="true"><i style={{ width: `${(row.overdue / most) * 100}%` }} /></span></span></td>
      <td>{row.open}</td><td className="nowrap">{row.overdue ? plural(row.averageDaysLate, 'day') : 'None'}</td></tr>)}</tbody></table></div>;
}

// The whole team in numbers. The server counted all of them.
function InsightsCard({ card, next }) {
  const { reminders } = card;
  const totals = [['Overdue tasks', `${card.overdue} of ${card.open} open`], ['Average delay', card.overdue ? plural(card.averageDaysLate, 'day') : 'None'],
    ['Reminders read', reminders.sent ? `${reminders.read} of ${reminders.sent}` : 'None sent yet'], ['Employees replied', reminders.sent ? `${reminders.replied} of ${reminders.sent}` : 'None sent yet']];
  return <section className="card profile">
    <div><h2><ChartColumn size={17} /> {card.title}</h2><p>{card.headline}</p></div>
    <dl className="totals">{totals.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <h3>By department</h3>
    <DelayTable name="Department" rows={card.departments.map((item) => ({ ...item, label: item.name, note: plural(item.employees, 'employee') }))} />
    {card.types.length > 0 && <><h3>By kind of work</h3><DelayTable name="Kind of work" rows={card.types.map((item) => ({ ...item, label: TYPE[item.type] }))} /></>}
    {reminders.approvedDrafts > 0 && <><h3>After a reminder</h3>
      <p>{reminders.completed} of {plural(reminders.tasks, 'reminded task')} {reminders.tasks === 1 ? 'is' : 'are'} completed now. HR approved {reminders.unedited} of {plural(reminders.approvedDrafts, 'AI draft')} without edits.</p>
      <small className="muted">This does not prove that the reminder was the reason.</small></>}
    {next}</section>;
}

// What to talk about comes from the records. Only the questions are written by AI, and they are labelled.
function BriefCard({ card, next }) {
  const toast = useToast();
  const copy = async () => {
    const lines = [card.title, card.detail, '', 'To talk about:', ...card.points.map((point) => `- ${point.title}: ${point.detail}`),
      ...(card.questions.length ? ['', card.byAi ? 'Suggested questions (AI):' : 'Standard questions:', ...card.questions.map((question) => `- ${question}`)] : [])];
    try { await navigator.clipboard.writeText(lines.join('\n')); toast('Brief copied'); } catch { toast('The browser did not allow copying', 'error'); }
  };
  return <section className="card profile">
    <div className="page-head"><div><h2><MessagesSquare size={17} /> {card.title}</h2><p>{card.detail}</p></div><Button icon={Copy} onClick={copy}>Copy</Button></div>
    <h3>To talk about <small>From the records</small></h3>
    {card.points.length ? <ul className="points">{card.points.map((point) => <li key={point.title + point.detail} className={point.tone}><strong>{point.title}</strong><small>{point.detail}</small></li>)}</ul>
      : <p className="muted">There are no open tasks or replies to discuss.</p>}
    {card.questions.length > 0 && <><h3>Suggested questions {card.byAi ? <Badge tone="purple">AI suggestion</Badge> : <Badge>Standard questions, not AI</Badge>}</h3>
      <ul className="questions">{card.questions.map((question) => <li key={question}>{question}</li>)}</ul></>}
    {card.problem && <p className="muted">{card.problem} The points above are complete.</p>}
    {next}</section>;
}

// One result of a command. "ask" runs a follow-up command.
export default function ResultCard({ card, text, busy, ask }) {
  const next = card.next?.length > 0 && (
    <div className="row"><small className="muted">Next:</small>{card.next.map((command) => <Button key={command} disabled={busy} onClick={() => ask(command)}>{command}</Button>)}</div>
  );

  if (card.kind === 'brief') return <BriefCard card={card} next={next} />;

  if (card.kind === 'insights') return <InsightsCard card={card} next={next} />;

  if (card.kind === 'employee') return <EmployeeCard card={card} next={next} />;

  if (card.kind === 'tasks') return <section className="card"><h2>{card.title}</h2>
    {card.rows.length > 0 && <TaskTable rows={card.rows} />}
    {card.total > card.rows.length && <small className="muted">Showing the first {card.rows.length}. Add a department or a name to see fewer.</small>}{next}</section>;

  if (card.kind === 'conflicts') return <section className="card"><h2>{card.title}</h2>
    {card.rows.map((row) => <div key={row.employee} className="conflict"><p><strong>{row.employee}</strong> <span className="muted">{row.department}</span></p>
      <ul>{row.tasks.map((task) => <li key={task.type + task.task}><span>{task.task}</span><span className={task.isOverdue ? 'late' : 'muted'}>{deadline(task.dueDate)}, {timing(task.dueDate).toLowerCase()}</span></li>)}</ul></div>)}{next}</section>;

  if (card.kind === 'actions') return <section className="card"><h2>{card.title}</h2>
    <ol className="actions">{card.rows.map((row) => <li key={row.title}><Priority value={row.priority} />
      <div><strong>{row.title}</strong><small>{row.detail}</small></div>
      {row.link ? <Link className="btn" to={row.link}>{row.linkText} <ArrowRight size={15} /></Link>
        : <Button disabled={busy} onClick={() => ask(row.command)}>{row.command === text ? 'Run again' : row.command.startsWith('Prepare') ? 'Prepare reminders' : row.command.startsWith('Escalate') ? 'Prepare escalation' : 'Show them'}</Button>}</li>)}</ol></section>;

  if (card.kind === 'question') return <section className="card"><h2><CircleHelp size={17} /> {card.title}</h2>
    {card.options.length > 0 && <div className="row">{card.options.map((option) => <Button key={option} disabled={busy} onClick={() => ask(option.includes(' ') && option.split(' ').length > 3 ? option : `${text} (${option})`)}>{option}</Button>)}</div>}</section>;

  return <section className="card"><h2><Info size={17} /> {card.title}</h2><p className="muted">{card.detail}</p>
    {card.link && <div className="row"><Link className="btn" to={card.link}>{card.linkText} <ArrowRight size={15} /></Link></div>}
    {card.skipped?.length > 0 && <Skipped items={card.skipped} />}</section>;
}
