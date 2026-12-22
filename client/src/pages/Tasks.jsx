import { useRef, useState } from 'react';
import { Check, Download, ListChecks, Plus, Upload } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLoad, useTask, useToast } from '../lib/hooks.jsx';
import { STATUS, TYPE, deadline, plural, timing, todayIso } from '../lib/format.js';
import { Badge, Button, Empty, Loaded, Notice, PageHead, Tabs } from '../components/ui.jsx';

const shift = (days) => new Date(Date.parse(todayIso()) + days * 86_400_000).toISOString().slice(0, 10);
const sampleCsv = () => [
  'employee_code,employee_name,department,task_title,task_type,due_date,status,employee_email',
  `EMP201,Sana Kapoor,Legal,Submit signed NDA,document,${shift(-9)},pending,`,
  `EMP202,Arjun Pillai,Engineering,Cloud security training,training,${shift(-2)},in_progress,`,
  `EMP203,Tara Bose,Finance,Annual performance review,performance_review,${shift(6)},pending,`
].join('\n');

function download() {
  const url = URL.createObjectURL(new Blob([sampleCsv()], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: 'sample-tasks.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Tasks() {
  const state = useLoad('/tasks');
  const [view, setView] = useState('open');
  const [result, setResult] = useState(null);
  const [busy, run] = useTask();
  const toast = useToast();
  const file = useRef();
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState(null);

  const upload = (e) => {
    const chosen = e.target.files[0];
    e.target.value = '';
    if (!chosen) return;
    setResult(null);
    run('upload', async () => {
      const body = new FormData();
      body.set('file', chosen);
      const r = await api('/tasks/import', 'POST', body);
      setResult(r);
      if (r.added + r.updated) toast('Tasks imported. Run a scan to check them.');
      await state.reload();
    });
  };
  const complete = (task) => run(task._id, async () => {
    await api(`/tasks/${task._id}`, 'PATCH', { status: 'completed' });
    toast('Marked complete. Any open recommendation for it is closed.');
    await state.reload();
  });

  const move = (task, dueDate) => run(task._id, async () => {
    await api(`/tasks/${task._id}`, 'PATCH', { dueDate });
    setMoving(null);
    toast('Deadline changed. The next scan uses the new date.');
    await state.reload();
  });

  return <>
    <PageHead title="Employee tasks" text="The records the agent checks.">
      <Button icon={Plus} onClick={() => setAdding(!adding)}>Add task</Button>
      <Button icon={Download} onClick={download}>Sample CSV</Button>
      <input ref={file} hidden type="file" accept=".csv,text/csv" onChange={upload} />
      <Button variant="primary" icon={Upload} busy={busy === 'upload'} onClick={() => file.current.click()}>Upload CSV</Button>
    </PageHead>
    {adding && <AddTask onClose={() => setAdding(false)} onAdded={state.reload} />}
    {result && <Notice tone={result.errors.length ? 'amber' : 'green'}>
      <strong>{result.added} added, {result.updated} updated, {result.unchanged} unchanged.</strong>
      {result.errors.length > 0 && <><p>{plural(result.errors.length, 'row')} skipped:</p><ul>{result.errors.slice(0, 10).map((e) => <li key={e.line}>Line {e.line}: {e.message}</li>)}</ul>{result.errors.length > 10 && <p>and {result.errors.length - 10} more.</p>}</>}
    </Notice>}
    <Loaded state={state}>{({ tasks }) => {
      const open = tasks.filter((t) => t.status !== 'completed');
      const groups = { open, overdue: open.filter((t) => t.dueDate < todayIso()), completed: tasks.filter((t) => t.status === 'completed') };
      const rows = groups[view];
      return <>
        <Tabs value={view} onChange={setView} options={[['open', `Open ${open.length}`], ['overdue', `Overdue ${groups.overdue.length}`], ['completed', `Completed ${groups.completed.length}`]]} />
        {rows.length ? <div className="card scroll"><table>
          <thead><tr><th>Employee</th><th>Task</th><th>Type</th><th>Deadline</th><th>Status</th><th><span className="sr">Action</span></th></tr></thead>
          <tbody>{rows.map((t) => {
            const done = t.status === 'completed';
            const late = !done && t.dueDate < todayIso();
            return <tr key={t._id}>
              <td><strong>{t.employee.name}</strong><small>{t.employee.department}</small></td><td>{t.title}</td><td>{TYPE[t.type]}</td>
              <td className="nowrap">{moving === t._id
                ? <input type="date" autoFocus aria-label={`New deadline for ${t.title}`} defaultValue={t.dueDate} onBlur={(e) => (e.target.value && e.target.value !== t.dueDate ? move(t, e.target.value) : setMoving(null))} />
                : deadline(t.dueDate)}{!done && <small className={late ? 'late' : ''}>{timing(t.dueDate)}</small>}</td>
              <td><Badge tone={done ? 'green' : t.status === 'in_progress' ? 'blue' : 'grey'}>{STATUS[t.status]}</Badge></td>
              <td>{!done && <Button variant="ghost" icon={Check} busy={busy === t._id} disabled={Boolean(busy)} onClick={() => complete(t)}>Mark complete</Button>}
                {!done && <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setMoving(t._id)}>Change date</Button>}</td>
            </tr>;
          })}</tbody></table></div> : <Empty icon={ListChecks} title="No tasks here" />}
      </>;
    }}</Loaded>
  </>;
}

function AddTask({ onClose, onAdded }) {
  const people = useLoad('/employees');
  const [busy, run] = useTask();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    run('add', async () => {
      await api('/tasks', 'POST', Object.fromEntries(new FormData(form)));
      toast('Task added');
      onClose();
      await onAdded();
    });
  };
  return <Loaded state={people}>{({ employees }) => (
    <form className="card" onSubmit={submit}>
      <h2>Add a task</h2>
      <div className="fields">
        <label>Employee<select name="employee" required defaultValue=""><option value="" disabled>Choose</option>
          {employees.filter((p) => p.active).map((p) => <option key={p._id} value={p._id}>{p.name} ({p.code})</option>)}</select></label>
        <label>Type<select name="type">{Object.entries(TYPE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Task<input name="title" required maxLength={120} /></label>
        <label>Deadline<input name="dueDate" type="date" required /></label>
      </div>
      <div className="row"><Button type="submit" variant="primary" busy={busy === 'add'}>Add task</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
    </form>
  )}</Loaded>;
}
