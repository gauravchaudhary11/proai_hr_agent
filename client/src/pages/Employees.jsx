import { useState } from 'react';
import { Plus, Users } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLoad, useTask, useToast } from '../lib/hooks.jsx';
import { Badge, Button, Empty, Loaded, Notice, PageHead } from '../components/ui.jsx';

const ACCOUNT = { active: ['green', 'Active'], invited: ['amber', 'Invited'], none: ['grey', 'No account'] };

export default function Employees({ me }) {
  const state = useLoad('/employees');
  const [form, setForm] = useState(null); // null, 'new' or the employee being edited
  const [invite, setInvite] = useState(null);
  const [busy, run] = useTask();
  const toast = useToast();

  const save = (e) => {
    e.preventDefault();
    const body = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, value]) => value.trim()));
    run('save', async () => {
      const result = form === 'new' ? await api('/employees', 'POST', body) : await api(`/employees/${form._id}`, 'PATCH', body);
      setInvite(result.invite || null);
      toast('Employee saved');
      setForm(null);
      await state.reload();
    });
  };
  const sendInvite = (person) => run(person._id, async () => {
    setInvite((await api(`/employees/${person._id}/invite`, 'POST', {})).invite);
    await state.reload();
  });
  const setActive = (person, active) => run(person._id, async () => {
    if (!active && !window.confirm(`${person.name} will be signed out and will get no more reminders. Continue?`)) return;
    await api(`/employees/${person._id}`, 'PATCH', { active });
    toast(active ? 'Employee is active again' : 'Employee deactivated');
    await state.reload();
  });

  return <>
    <PageHead title="Employees" text="Who is monitored, and who can sign in.">
      <Button variant="primary" icon={Plus} onClick={() => setForm('new')}>Add employee</Button>
    </PageHead>
    {invite && (invite.link
      ? <Notice><strong>The invite was not emailed. {invite.email.error}</strong><p>Give this private link only to {invite.name}. It works once, for 7 days:</p><p className="link-box">{invite.link}</p></Notice>
      : <Notice tone="green">Invite emailed to {invite.name}.</Notice>)}
    {form && <EmployeeForm key={form._id || 'new'} employee={form === 'new' ? null : form} isSelf={form._id === me.employeeId} people={state.data?.employees ?? []} busy={busy === 'save'} onSubmit={save} onCancel={() => setForm(null)} />}

    <Loaded state={state}>{({ employees }) => employees.length ? <div className="card scroll"><table>
      <thead><tr><th>Employee</th><th>Email</th><th>Account</th><th>Role</th><th><span className="sr">Actions</span></th></tr></thead>
      <tbody>{employees.map((p) => {
        const [tone, label] = p.active ? ACCOUNT[p.account] : ['red', 'Inactive'];
        return <tr key={p._id}>
          <td><strong>{p.name}</strong><small>{p.code}, {p.department}</small>{p.manager && <small>Manager: {employees.find((m) => m._id === p.manager)?.name}</small>}</td>
          <td>{p.email || <span className="muted">Not added</span>}</td>
          <td><Badge tone={tone}>{label}</Badge></td>
          <td>{p.role === 'HR' ? 'HR' : 'Employee'}</td>
          <td><div className="row nowrap-row">
            <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setForm(p)}>Edit</Button>
            {p.active && p.email && p.account !== 'active' && <Button variant="ghost" busy={busy === p._id} disabled={Boolean(busy)} onClick={() => sendInvite(p)}>{p.account === 'invited' ? 'Invite again' : 'Invite'}</Button>}
            {p._id !== me.employeeId && <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setActive(p, !p.active)}>{p.active ? 'Deactivate' : 'Activate'}</Button>}
          </div></td>
        </tr>;
      })}</tbody></table></div> : <Empty icon={Users} title="No employees yet" text="Add one here, or upload a CSV of tasks." />}</Loaded>
  </>;
}

function EmployeeForm({ employee, isSelf, people, busy, onSubmit, onCancel }) {
  const hasAccount = employee && employee.account !== 'none';
  return (
    <form className="card" onSubmit={onSubmit}>
      <h2>{employee ? `Edit ${employee.name}` : 'Add an employee'}</h2>
      <div className="fields">
        {!employee && <label>Employee code<input name="code" required maxLength={20} /></label>}
        <label>Full name<input name="name" required maxLength={80} defaultValue={employee?.name} /></label>
        <label>Department<input name="department" required maxLength={60} defaultValue={employee?.department} /></label>
        <label>Work email<input name="email" type="email" required={Boolean(employee?.email)} defaultValue={employee?.email} /></label>
        <label>Manager<select name="manager" defaultValue={employee?.manager || 'none'}><option value="none">No manager</option>
          {people.filter((p) => p._id !== employee?._id && (p.active || p._id === employee?.manager)).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></label>
        {(!employee || hasAccount) && !isSelf && <label>Role<select name="role" defaultValue={employee?.role || 'EMPLOYEE'}><option value="EMPLOYEE">Employee</option><option value="HR">HR (full access)</option></select></label>}
      </div>
      {!employee && <small className="muted">If you add an email, the person gets an invite to choose a password.</small>}
      <div className="row"><Button type="submit" variant="primary" busy={busy}>Save</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}
