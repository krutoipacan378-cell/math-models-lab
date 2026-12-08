import type { ReactNode } from 'react'
import { useState } from 'react'
import { copyText, toCSV, type Row } from '../lib/csv'

export function Panel({ title, actions, children, className = '', bodyClass = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={'panel min-w-0 rounded-[6px] border border-line bg-surface shadow-[0_1px_0_rgba(255,255,255,0.02)_inset] ' + className}>
      {(title || actions) && (
        <header className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-2">
          <h3 className="flex min-w-0 items-center gap-2 text-[10.5px] font-medium uppercase tracking-[0.16em] text-fg-2"><span className="h-3 w-[2px] rounded-full bg-accent/70" />{title}</h3>
          <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
        </header>
      )}
      <div className={'p-3.5 ' + bodyClass}>{children}</div>
    </section>
  )
}

type BtnProps = { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'default'; disabled?: boolean; title?: string; className?: string; active?: boolean }
export function Button({ children, onClick, variant = 'default', disabled, title, className = '', active }: BtnProps) {
  const base = 'inline-flex items-center justify-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-xs font-medium tracking-wide transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-accent cursor-pointer select-none whitespace-nowrap'
  const v = variant === 'primary'
    ? 'bg-accent text-accent-fg hover:brightness-110'
    : variant === 'ghost'
      ? 'text-fg-2 hover:bg-surface-2 hover:text-fg'
      : active
        ? 'border border-accent bg-[var(--accent-soft)] text-fg'
        : 'border border-line bg-surface-2 text-fg hover:border-fg-3'
  return <button type="button" title={title} disabled={disabled} onClick={onClick} className={`${base} ${v} ${className}`}>{children}</button>
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-md border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={'rounded px-2.5 py-1 text-xs transition-colors cursor-pointer ' + (o.value === value ? 'bg-surface text-fg shadow-sm ring-1 ring-line' : 'text-fg-2 hover:text-fg')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export type Stat = { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: 'accent' | 'good' | 'bad' }
export function StatsCard({ items, cols }: { items: Stat[]; cols?: number }) {
  return (
    <div className="grid gap-px overflow-hidden rounded-[6px] border border-line [background:linear-gradient(var(--line),var(--line)),var(--surface-solid)]" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, max(${cols ? 100 / cols - 1 + "%" : "140px"}, 132px)), 1fr))` }}>
      {items.map((s, i) => (
        <div key={i} className={'relative bg-[var(--surface-solid)] px-3.5 py-2.5 ' + (s.tone === 'accent' ? 'bg-[linear-gradient(180deg,var(--accent-soft),transparent_70%)]' : '')}>
          {s.tone === 'accent' && <span className="absolute inset-x-0 top-0 h-px bg-accent/70" />}
          <div className="text-[9.5px] font-medium uppercase tracking-[0.08em] text-fg-3 sm:tracking-[0.16em]">{s.label}</div>
          <div className={'num mt-1 text-[19px] font-medium leading-tight tracking-tight ' + (s.tone === 'accent' ? 'text-accent' : s.tone === 'good' ? 'text-good' : s.tone === 'bad' ? 'text-bad' : 'text-fg')}>{s.value}</div>
          {s.hint && <div className="num mt-0.5 text-[11px] text-fg-3">{s.hint}</div>}
        </div>
      ))}
    </div>
  )
}

export function CsvButton({ rows, columns, label = 'Копировать CSV' }: { rows: () => Row[]; columns?: string[]; label?: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'err'>('idle')
  return (
    <Button title="Скопировать данные в буфер обмена в формате CSV" onClick={async () => {
      const r = rows()
      const ok = r.length > 0 && (await copyText(toCSV(r, columns)))
      setState(ok ? 'ok' : 'err')
      setTimeout(() => setState('idle'), 1600)
    }}>
      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="5" y="5" width="9" height="9" rx="1.5" /><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" /></svg>
      {state === 'ok' ? 'Скопировано' : state === 'err' ? 'Нет данных' : label}
    </Button>
  )
}

export function Legend({ items }: { items: { label: ReactNode; color: string; dash?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-fg-2">
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          <svg width="16" height="8"><line x1="1" y1="4" x2="15" y2="4" stroke={it.color} strokeWidth="2" strokeDasharray={it.dash ? '3 2' : undefined} strokeLinecap="round" /></svg>
          {it.label}
        </span>
      ))}
    </div>
  )
}

export function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'error' }) {
  const c = tone === 'error' ? 'border-bad/50 text-bad' : tone === 'warn' ? 'border-[var(--s4)]/60 text-fg-2' : 'border-line text-fg-2'
  return <div className={'rounded-md border border-dashed px-3 py-2 text-xs ' + c}>{children}</div>
}

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-fg-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-fg-3">{hint}</span>}
    </label>
  )
}

export const inputCls = 'w-full rounded-md border border-line bg-surface-2 px-2 py-1.5 text-xs text-fg outline-none focus:border-accent num'

export function NumInput({ value, onChange, step = 'any', className = '', min, max }: { value: number; onChange: (v: number) => void; step?: number | 'any'; className?: string; min?: number; max?: number }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input type="number" step={step} min={min} max={max} className={inputCls + ' ' + className}
      value={draft ?? String(value)}
      onChange={(e) => { setDraft(e.target.value); const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v) }}
      onBlur={() => setDraft(null)} />
  )
}
