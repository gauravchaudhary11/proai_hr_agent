import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Brand } from '../App.jsx';
import { Button, Notice } from '../components/ui.jsx';

// Opened from an invite or reset link: /set-password#token
export default function SetPassword({ onDone }) {
  const [token] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState('');
  const [error, setError] = useState(token ? '' : 'This link is not complete. Open the full link from your email.');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      setEmail((await api('/auth/set-password', 'POST', { token, password })).email);
      onDone();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="login"><form className="card" onSubmit={submit}>
      <Brand />
      <h1>{email ? 'Password saved' : 'Choose your password'}</h1>
      {error && <Notice tone="red">{error}</Notice>}
      {email ? <>
        <p>You can now sign in as {email}.</p>
        <Button variant="primary" onClick={() => navigate('/', { replace: true })}>Go to sign in</Button>
      </> : <>
        <label>New password (10 or more characters)<input type="password" required minLength={10} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <Button type="submit" variant="primary" busy={busy} disabled={!token}>Save password</Button>
        <Button variant="ghost" onClick={() => navigate('/', { replace: true })}>Back to sign in</Button>
      </>}
    </form></div>
  );
}
