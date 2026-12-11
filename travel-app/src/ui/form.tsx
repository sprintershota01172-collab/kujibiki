import type { ReactNode } from 'react';
import { CURRENCIES } from '../lib/labels';
import { Icon, type IconName } from './Icon';

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <div className="field-error" role="alert">{error}</div> : hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="toggle">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </span>
  );
}

export function ToggleRow({ label, sub, checked, onChange }: { label: string; sub?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="row">
      <div className="grow">
        <div className="label">{label}</div>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function CurrencySelect({ value, onChange, id, extra = [] }: { value: string; onChange: (v: string) => void; id?: string; extra?: string[] }) {
  const codes = new Set(CURRENCIES.map((c) => c.code));
  const more = extra.filter((c) => c && !codes.has(c));
  return (
    <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {more.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
      {CURRENCIES.map((c) => (
        <option key={c.code} value={c.code}>
          {c.code} {c.name}
        </option>
      ))}
    </select>
  );
}

/** 数値入力（全角数字・カンマも受け付け、文字列のまま保持） */
export function AmountInput({ value, onChange, id, placeholder, invalid }: { value: string; onChange: (v: string) => void; id?: string; placeholder?: string; invalid?: boolean }) {
  return <input id={id} className={`input${invalid ? ' invalid' : ''}`} inputMode="decimal" autoComplete="off" placeholder={placeholder ?? '0'} value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function Empty({ icon, title, text, children }: { icon: IconName; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true"><Icon name={icon} /></div>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}
