import type { ReactNode } from 'react'
import { useState } from 'react'
import { copyText, toCSV, type Row } from '../lib/csv'

export function Panel({ title, actions, children, className = '', bodyClass = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={'panel min-w-0 ' + className}>
      {(title || actions) && (
        <header className="panel-h">
          <h3>{title}</h3>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">{actions}</div>
        </header>
      )}
      <div className={'panel-b ' + bodyClass}>{children}</div>
    </section>
  )
}

type BtnProps = { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'default'; disabled?: boolean; title?: string; className?: string; active?: boolean }
export function Button({ children, onClick, variant = 'default', disabled, title, className = '', active }: BtnProps) {
  const v = variant === 'primary' ? 'btn-main' : variant === 'ghost' ? 'btn-ghost' : active ? 'btn-on' : ''
  return <button type="button" title={title} disabled={disabled} onClick={onClick} aria-pressed={active} className={`btn ${v} ${className}`}>{children}</button>
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

export type Stat = { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: 'accent' | 'good' | 'bad' }
export function StatsCard({ items, cols }: { items: Stat[]; cols?: number }) {
  return (
    <div className="card stats" style={{ gridTemplateColumns: cols === 1 ? '1fr' : `repeat(auto-fit, minmax(min(100%, max(${cols ? 100 / cols - 3 + '%' : '150px'}, 140px)), 1fr))` }}>
      {items.map((s, i) => (
        <div key={i} data-stat>
          <div className="text-[13.5px] leading-snug text-fg-2">{s.label}</div>
          <div className={'num mt-1.5 text-[23px] font-semibold leading-tight tracking-[-0.02em] ' + (s.tone === 'accent' ? 'text-accent' : s.tone === 'good' ? 'text-good' : s.tone === 'bad' ? 'text-bad' : 'text-fg')}>{s.value}</div>
          {s.hint && <div className="num mt-1 text-[13px] leading-snug text-fg-3">{s.hint}</div>}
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

/** Те же штрихи, что у линий (charts.tsx, dashOf), в масштабе короткого образца. */
const LEGEND_DASH: Record<string, string> = { 'var(--s4)': '6 3', 'var(--s5)': '2 2', 'var(--s6)': '7 2 1 2', 'var(--s7)': '4 2', 'var(--s8)': '9 3' }
export function Legend({ items }: { items: { label: ReactNode; color: string; dash?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-fg-2">
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden><line x1="1" y1="4" x2="21" y2="4" stroke={it.color} strokeWidth="2" strokeDasharray={it.dash ? '3 2' : LEGEND_DASH[it.color]} strokeLinecap="butt" /></svg>
          {it.label}
        </span>
      ))}
    </div>
  )
}

export function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'error' }) {
  const c = tone === 'info' ? 'border-line bg-surface-2 text-fg-2' : tone === 'warn' ? 'border-[color-mix(in_srgb,var(--warn)_40%,var(--line))] bg-[var(--warn-soft)] text-fg' : 'border-[color-mix(in_srgb,var(--bad)_40%,var(--line))] bg-bad-soft text-fg'
  return <div className={'rounded-xl border px-3.5 py-2.5 text-[14px] leading-relaxed ' + c}>{children}</div>
}

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] text-fg-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-fg-3">{hint}</span>}
    </label>
  )
}

export const inputCls = 'field field-dense w-full num'

export function NumInput({ value, onChange, step = 'any', className = '', min, max }: { value: number; onChange: (v: number) => void; step?: number | 'any'; className?: string; min?: number; max?: number }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input type="number" step={step} min={min} max={max} className={inputCls + ' ' + className}
      value={draft ?? String(value)}
      onChange={(e) => { setDraft(e.target.value); const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v) }}
      onBlur={() => setDraft(null)} />
  )
}
