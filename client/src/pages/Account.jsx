import { api, setToken } from '../lib/api.js';
import { useTask, useToast } from '../lib/hooks.jsx';
import { Button, PageHead } from '../components/ui.jsx';

export default function Account({ user }) {
  const [busy, run] = useTask();
  const toast = useToast();
  const submit = (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    run('save', async () => {
      const { token } = await api('/auth/change-password', 'POST', Object.fromEntries(new FormData(form)));
      setToken(token);
      form.reset();
      toast('Password changed. Other devices are signed out.');
    });
  };
  return <>
    <PageHead title="My account" text={`${user.name}, ${user.email}`} />
    <form className="card" onSubmit={submit}>
      <h2>Change password</h2>
      <input hidden readOnly type="email" autoComplete="username" value={user.email} />
      <div className="fields">
        <label>Current password<input name="currentPassword" type="password" required autoComplete="current-password" /></label>
        <label>New password (10 or more characters)<input name="password" type="password" required minLength={10} maxLength={72} autoComplete="new-password" /></label>
      </div>
      <div className="row"><Button type="submit" variant="primary" busy={Boolean(busy)}>Change password</Button></div>
    </form>
  </>;
}
