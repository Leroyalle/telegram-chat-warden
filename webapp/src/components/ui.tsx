import { type ReactNode, useEffect, useState } from 'react';

export function Section(props: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      {props.title && <h2 className="section-header">{props.title}</h2>}
      <div className="section-body">{props.children}</div>
      {props.footer && <p className="section-footer">{props.footer}</p>}
    </section>
  );
}

export function Row(props: {
  title: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  value?: ReactNode;
  children?: ReactNode;
  onClick?: () => void;
  stacked?: boolean;
  chevron?: boolean;
}) {
  const className = ['row', props.onClick && 'clickable', props.stacked && 'stacked'].filter(Boolean).join(' ');
  const header = (
    <>
      {props.icon}
      <div className="row-main">
        <div className="row-title">{props.title}</div>
        {props.hint && <div className="row-hint">{props.hint}</div>}
      </div>
      {props.value !== undefined && <span className="row-value">{props.value}</span>}
      {props.chevron && <span className="chevron" aria-hidden />}
    </>
  );
  if (props.stacked) {
    return (
      <div className={className}>
        <div className="row-head">{header}</div>
        {props.children}
      </div>
    );
  }
  return (
    <div className={className} onClick={props.onClick} role={props.onClick ? 'button' : undefined}>
      {header}
      {props.children}
    </div>
  );
}

export function Toggle(props: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      className="toggle"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
    />
  );
}

export function ToggleRow(props: {
  title: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Row title={props.title} hint={props.hint}>
      <Toggle checked={props.checked} onChange={props.onChange} disabled={props.disabled} label={String(props.title)} />
    </Row>
  );
}

export function SliderRow(props: {
  title: ReactNode;
  hint?: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  return (
    <Row title={props.title} hint={props.hint} stacked>
      <div className="slider">
        <input
          type="range"
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          value={props.value}
          onChange={event => props.onChange(Number(event.target.value))}
        />
        <output>{props.format ? props.format(props.value) : props.value}</output>
      </div>
    </Row>
  );
}

/** Numeric input that only commits valid values within range; integers unless `decimals` is set. */
export function NumberRow(props: {
  title: ReactNode;
  hint?: ReactNode;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  prefix?: string;
  decimals?: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(props.value));
  useEffect(() => setDraft(String(props.value)), [props.value]);
  const decimals = props.decimals ?? 0;

  const commit = () => {
    const parsed = Number(Number.parseFloat(draft.replace(',', '.')).toFixed(decimals));
    if (Number.isNaN(parsed)) return setDraft(String(props.value));
    const clamped = Math.min(props.max, Math.max(props.min, parsed));
    setDraft(String(clamped));
    if (clamped !== props.value) props.onChange(clamped);
  };

  return (
    <Row title={props.title} hint={props.hint}>
      {props.prefix && <span className="muted">{props.prefix}</span>}
      <input
        className="input compact"
        inputMode={decimals ? 'decimal' : 'numeric'}
        value={draft}
        onChange={event => setDraft(event.target.value.replace(decimals ? /[^\d.,]/g : /[^\d]/g, ''))}
        onBlur={commit}
        onKeyDown={event => event.key === 'Enter' && (event.target as HTMLInputElement).blur()}
      />
      {props.suffix && <span className="muted">{props.suffix}</span>}
    </Row>
  );
}

export function Segmented<T extends string | number>(props: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group">
      {props.options.map(option => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === props.value}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ChipsInput(props: {
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  max: number;
  maxLength: number;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const items = draft
      .split(',')
      .map(item => item.trim())
      .filter(item => item && item.length <= props.maxLength);
    const next = [...new Set([...props.values, ...items])].slice(0, props.max);
    props.onChange(next);
    setDraft('');
  };
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {props.values.length > 0 && (
        <div className="chips">
          {props.values.map(value => (
            <span className="chip" key={value}>
              {value}
              <button type="button" aria-label={`Удалить ${value}`} onClick={() => props.onChange(props.values.filter(v => v !== value))}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          className="input"
          value={draft}
          placeholder={props.placeholder}
          maxLength={props.maxLength * 5}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="btn secondary" onClick={add} disabled={!draft.trim() || props.values.length >= props.max}>
          Добавить
        </button>
      </div>
    </div>
  );
}

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Загрузка" />;
}

export function Loading() {
  return (
    <div className="center">
      <Spinner />
    </div>
  );
}

export function ErrorState(props: { message: string; onRetry?: () => void }) {
  return (
    <div className="center">
      <div style={{ fontSize: 40 }}>😵</div>
      <div>{props.message}</div>
      {props.onRetry && (
        <button className="btn secondary" onClick={props.onRetry}>
          Повторить
        </button>
      )}
    </div>
  );
}

export function Empty(props: { icon: string; children: ReactNode }) {
  return (
    <div className="row" style={{ justifyContent: 'center', color: 'var(--hint)', padding: 24, textAlign: 'center' }}>
      <span style={{ fontSize: 22 }}>{props.icon}</span> {props.children}
    </div>
  );
}
