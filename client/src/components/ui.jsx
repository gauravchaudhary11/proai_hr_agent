import { CircleAlert, LoaderCircle } from 'lucide-react';

export const Badge = ({ tone = 'grey', children }) => <span className={`badge ${tone}`}>{children}</span>;

export function Button({ variant = '', busy, icon: Icon, children, disabled, ...rest }) {
  return (
    <button type="button" className={`btn ${variant}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <LoaderCircle size={16} className="spin" /> : Icon && <Icon size={16} />}{children}
    </button>
  );
}
export const PageHead = ({ title, text, children }) => (
  <header className="page-head"><div><h1>{title}</h1><p>{text}</p></div><div className="row">{children}</div></header>
);
export const Notice = ({ tone = 'amber', children }) => <div className={`notice ${tone}`}><CircleAlert size={18} /><div>{children}</div></div>;
export const Empty = ({ icon: Icon, title, text, children }) => (
  <div className="card empty">{Icon && <Icon size={28} />}<strong>{title}</strong>{text && <p>{text}</p>}{children}</div>
);
export function Loaded({ state, children }) {
  if (state.data) return children(state.data);
  if (state.error) return <Empty icon={CircleAlert} title="This could not be loaded" text={state.error}><Button onClick={state.reload}>Try again</Button></Empty>;
  return <div className="loading" role="status"><LoaderCircle size={20} className="spin" />Loading</div>;
}
export const Tabs = ({ value, onChange, options }) => (
  <div className="tabs" role="group">{options.map(([key, label]) => (
    <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)}>{label}</button>
  ))}</div>
);
