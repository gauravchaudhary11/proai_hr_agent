import { Link } from 'react-router-dom';
import { ArrowRight, CircleHelp, Info } from 'lucide-react';
import { PRIORITY, STATUS, TYPE, deadline, timing } from '../lib/format.js';
import { Badge, Button } from './ui.jsx';

const Priority = ({ value }) => <Badge tone={PRIORITY[value][0]}>{PRIORITY[value][1]}</Badge>;

function TaskTable({ rows }) {
  return <div className="table-wrap"><table>
    <thead><tr><th>Employee</th><th>Task</th><th>Deadline</th><th>Status</th><th>Priority</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={`${row.employee}${row.type}${row.task}`}>
      <td><strong>{row.employee}</strong><small>{row.department}</small></td>
      <td>{row.task}<small>{TYPE[row.type]}</small></td>
      <td className="nowrap">{deadline(row.dueDate)}<small className={row.isOverdue ? 'late' : ''}>{timing(row.dueDate)}</small></td>
      <td className="nowrap">{STATUS[row.status]}</td><td><Priority value={row.priority} /></td>
    </tr>)}</tbody></table></div>;
}

export const Skipped = ({ items }) => items?.length > 0 && (
  <details className="skipped"><summary>{items.length} left out, and why</summary>
    <ul>{items.map((item) => <li key={item.title}><strong>{item.title}</strong> {item.reason}</li>)}</ul></details>
);

// One result of a command. "ask" runs a follow-up command.
export default function ResultCard({ card, text, busy, ask }) {
  const next = card.next?.length > 0 && (
    <div className="row"><small className="muted">Next:</small>{card.next.map((command) => <Button key={command} disabled={busy} onClick={() => ask(command)}>{command}</Button>)}</div>
  );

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
        : <Button disabled={busy} onClick={() => ask(row.command)}>{row.command === text ? 'Run again' : row.command.startsWith('Prepare') ? 'Prepare reminders' : 'Show them'}</Button>}</li>)}</ol></section>;

  if (card.kind === 'question') return <section className="card"><h2><CircleHelp size={17} /> {card.title}</h2>
    {card.options.length > 0 && <div className="row">{card.options.map((option) => <Button key={option} disabled={busy} onClick={() => ask(option.includes(' ') && option.split(' ').length > 3 ? option : `${text} (${option})`)}>{option}</Button>)}</div>}</section>;

  return <section className="card"><h2><Info size={17} /> {card.title}</h2><p className="muted">{card.detail}</p>
    {card.link && <div className="row"><Link className="btn" to={card.link}>{card.linkText} <ArrowRight size={15} /></Link></div>}
    {card.skipped?.length > 0 && <Skipped items={card.skipped} />}</section>;
}
