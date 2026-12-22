import { useState } from 'react';
import { api } from '../lib/api.js';
import { Brand } from '../App.jsx';
import { Button, Notice } from '../components/ui.jsx';

export default function Login({ onLogin }) {
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setNotice(null);
    try {
      if (forgot) {
        const { message } = await api('/auth/forgot-password', 'POST', { email });
        setNotice({ tone: 'green', text: message });
      } else {
        const { token } = await api('/auth/login', 'POST', { email, password });
        await onLogin(token);
        return; // this page is gone now
      }
    } catch (err) { setNotice({ tone: 'red', text: err.message }); }
    setBusy(false);
  };
  const toggle = () => { setForgot(!forgot); setNotice(null); };

  return (
    <div className="login"><form className="card" onSubmit={submit}>
      <Brand />
      <h1>{forgot ? 'Reset your password' : 'Sign in'}</h1>
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      <label>Work email<input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {!forgot && <>
        <label>Password<input type={show ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>
      </>}
      <Button type="submit" variant="primary" busy={busy}>{forgot ? 'Send reset link' : 'Sign in'}</Button>
      <Button variant="ghost" onClick={toggle}>{forgot ? 'Back to sign in' : 'Forgot password?'}</Button>
      {!forgot && <small className="muted">New here? Your HR team sends you an invite link.</small>}
    </form></div>
  );
}
