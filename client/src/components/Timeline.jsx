import { useEffect, useState } from 'react';
import { Activity, Check, Clock, LoaderCircle, Minus, X } from 'lucide-react';
import { plural } from '../lib/format.js';

const ICON = { running: LoaderCircle, done: Check, failed: X, waiting: Clock, skipped: Minus };
const time = (at) => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Kolkata' });
const duration = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

// Shows the events that the server sent. Nothing here is made up in the browser.
export default function Timeline({ events, isWorking }) {
  const [open, setOpen] = useState(true);
  // On a small screen the list folds away when the work is finished, so the result is visible.
  useEffect(() => { setOpen(isWorking || window.innerWidth > 1100); }, [isWorking]);

  return (
    <details className="card timeline" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><h2><Activity size={17} /> Agent activity</h2><small>{plural(events.length, 'step')}</small></summary>
      <ol aria-live="polite">{events.map((event) => {
        const Icon = ICON[event.status];
        return <li key={event.id} className={event.status}>
          <span className="dot"><Icon size={13} strokeWidth={3} className={event.status === 'running' ? 'spin' : ''} aria-label={event.status} /></span>
          <div><strong>{event.name}</strong>{event.detail && <p>{event.detail}</p>}<small>{time(event.at)}{event.ms > 0 ? ` · ${duration(event.ms)}` : ''}</small></div>
        </li>;
      })}</ol>
    </details>
  );
}
