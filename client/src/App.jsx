import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Bell, Check, History as HistoryIcon, LayoutDashboard, ListChecks, LoaderCircle, LogOut, Sparkles, UserRound, Users } from 'lucide-react';
import { api, getToken, setToken } from './lib/api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import CommandCenter from './pages/CommandCenter.jsx';
import Tasks from './pages/Tasks.jsx';
import Employees from './pages/Employees.jsx';
import Account from './pages/Account.jsx';
import SetPassword from './pages/SetPassword.jsx';
import History from './pages/History.jsx';
import Notifications from './pages/Notifications.jsx';

const HR_LINKS = [['/', 'Dashboard', LayoutDashboard], ['/command', 'Command Center', Sparkles], ['/tasks', 'Employee tasks', ListChecks], ['/employees', 'Employees', Users], ['/history', 'Action history', HistoryIcon], ['/reminders', 'My reminders', Bell], ['/account', 'My account', UserRound]];
const EMPLOYEE_LINKS = [['/', 'Notifications', Bell], ['/account', 'My account', UserRound]];

export const Brand = () => <div className="brand"><span><Check size={20} strokeWidth={3} /></span><div>PeoplePilot AI<small>Proactive HR agent</small></div></div>;

export default function App() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const { pathname } = useLocation();
  const load = () => api('/auth/me').then(setSession);

  useEffect(() => {
    const end = () => setSession(null);
    window.addEventListener('session-ended', end);
    if (getToken()) load().catch(() => {}).finally(() => setChecking(false));
    return () => window.removeEventListener('session-ended', end);
  }, []);

  if (pathname === '/set-password') return <SetPassword onDone={() => { setToken(null); setSession(null); }} />;
  if (checking) return <div className="loading full" role="status"><LoaderCircle className="spin" />Loading</div>;
  if (!session) return <Login onLogin={(token) => { setToken(token); return load(); }} />;

  const { user, aiConfigured, emailConfigured } = session;
  const isHr = user.role === 'HR';
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Main">{(isHr ? HR_LINKS : EMPLOYEE_LINKS).map(([to, label, Icon]) => <NavLink key={to} to={to} end><Icon size={18} /><span>{label}</span></NavLink>)}</nav>
        <div className="account"><div><strong>{user.name}</strong><small>{isHr ? 'HR' : 'Employee'}</small></div>
          <button type="button" className="icon-btn" aria-label="Sign out" title="Sign out" onClick={() => { setToken(null); setSession(null); }}><LogOut size={18} /></button></div>
      </aside>
      <main>
        <Routes>
          {isHr ? <>
            <Route path="/" element={<Dashboard aiConfigured={aiConfigured} emailConfigured={emailConfigured} />} />
            <Route path="/command" element={<CommandCenter />} />
            <Route path="/reminders" element={<Notifications name={user.name} />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/employees" element={<Employees me={user} />} />
            <Route path="/history" element={<History />} />
          </> : <Route path="/" element={<Notifications name={user.name} />} />}
          <Route path="/account" element={<Account user={user} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
