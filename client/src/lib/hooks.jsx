import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { api } from './api.js';

export function useLoad(path) {
  const [state, setState] = useState({ data: null, error: null });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await api(path);
      if (id === latest.current) setState({ data, error: null });
    } catch (err) {
      if (id === latest.current) setState((s) => ({ ...s, error: err.message }));
    }
  }, [path]);
  useEffect(() => { reload(); return () => { latest.current += 1; }; }, [reload]);
  return { ...state, reload };
}

const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const show = useCallback((text, kind = 'success') => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4500);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>{t.kind === 'error' ? <CircleAlert size={18} /> : <CircleCheck size={18} />}<span>{t.text}</span></div>
      ))}</div>
    </ToastContext.Provider>
  );
}

// One request at a time per component. Failures become a visible message.
export function useTask() {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const lock = useRef(false);
  const run = async (name, fn) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(name);
    try { await fn(); } catch (err) { toast(err.message, 'error'); } finally { lock.current = false; setBusy(null); }
  };
  return [busy, run];
}
