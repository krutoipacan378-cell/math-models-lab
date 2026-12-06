import type { ParamSpec, ParamValue, Params, Preset } from '../models/types'
import { Button, inputCls } from './ui'
import { useState } from 'react'
import { InfoButton } from './Info'
import { PRESETS_DETAILS, RESET_DETAILS } from '../details/common'

function fmtVal(v: number, spec: { step?: number; integer?: boolean; log?: boolean }) {
  if (spec.integer) return String(Math.round(v))
  if (spec.log && Math.abs(v) < 0.01 && v !== 0) return v.toExponential(1)
  const step = spec.step ?? 0.01
  const d = Math.max(0, Math.min(6, -Math.floor(Math.log10(step))))
  return v.toFixed(d)
}

function NumberParam({ spec, value, onChange }: { spec: Extract<ParamSpec, { kind: 'number' }>; value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const toSlider = (v: number) => (spec.log ? Math.log10(Math.max(v, 1e-12)) : v)
  const fromSlider = (s: number) => {
    let v = spec.log ? Math.pow(10, s) : s
    if (spec.integer) v = Math.round(v)
    if (spec.log && spec.integer) {
      // красивые значения: 1, 2, 5 × 10^k
      const m = Math.pow(10, Math.floor(Math.log10(v)))
      const r = v / m
      v = (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * m
    }
    return Math.min(spec.max, Math.max(spec.min, v))
  }
  const sMin = toSlider(spec.min), sMax = toSlider(spec.max)
  const sStep = spec.log ? (sMax - sMin) / 200 : spec.step ?? (spec.integer ? 1 : (spec.max - spec.min) / 200)
  return (
    <div>
      <div className="mb-0.5 flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1"><label className="text-[12px] text-fg-2" title={spec.hint}>{spec.label}{spec.unit && <span className="text-fg-3"> ({spec.unit})</span>}</label><InfoButton title={spec.label} d={spec.details} /></span>
        <input
          className="num w-[70px] rounded border border-transparent bg-transparent px-1 py-0.5 text-right text-[12px] text-fg outline-none hover:border-line focus:border-accent focus:bg-surface-2"
          value={draft ?? fmtVal(value, spec)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== null) {
              const v = parseFloat(draft.replace(',', '.'))
              if (Number.isFinite(v)) onChange(spec.integer ? Math.round(v) : v)
              setDraft(null)
            }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        />
      </div>
      <input type="range" min={sMin} max={sMax} step={sStep} value={toSlider(value)} aria-label={spec.label}
        onChange={(e) => onChange(fromSlider(parseFloat(e.target.value)))} />
      {spec.hint && <div className="text-[10.5px] leading-tight text-fg-3">{spec.hint}</div>}
    </div>
  )
}

export function ParamPanel({ schema, params, onChange, onReset, presets, onPreset }: {
  schema: ParamSpec[]; params: Params; onChange: (k: string, v: ParamValue) => void; onReset: () => void; presets: Preset[]; onPreset: (p: Preset) => void
}) {
  const activePreset = presets.find((p) => Object.entries(p.params).every(([k, v]) => params[k] === v))
  return (
    <div className="space-y-4">
      {presets.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-3">Пресеты <InfoButton title="Пресеты" d={PRESETS_DETAILS} /></div>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <Button key={p.name} active={activePreset?.name === p.name} onClick={() => onPreset(p)} title={p.note}>{p.name}</Button>
            ))}
          </div>
          {activePreset?.note && <div className="mt-1.5 text-[11px] text-fg-3">{activePreset.note}</div>}
        </div>
      )}
      <div className="space-y-3">
        {schema.filter((s) => !s.hidden && (!s.showIf || s.showIf(params))).map((s) => {
          const v = params[s.key]
          if (s.kind === 'number') return <NumberParam key={s.key} spec={s} value={Number(v)} onChange={(x) => onChange(s.key, x)} />
          if (s.kind === 'select') return (
            <div key={s.key}>
              <span className="mb-1 flex items-center gap-1.5"><label className="text-[12px] text-fg-2">{s.label}</label><InfoButton title={s.label} d={s.details} /></span>
              <select className={inputCls} value={String(v)} onChange={(e) => onChange(s.key, e.target.value)}>
                {s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {s.hint && <div className="mt-0.5 text-[10.5px] text-fg-3">{s.hint}</div>}
            </div>
          )
          if (s.kind === 'boolean') return (
            <label key={s.key} className="flex cursor-pointer items-center justify-between gap-2 text-[12px] text-fg-2">
              <span className="flex items-center gap-1.5"><span title={s.hint}>{s.label}</span><InfoButton title={s.label} d={s.details} /></span>
              <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={Boolean(v)} onChange={(e) => onChange(s.key, e.target.checked)} />
            </label>
          )
          return (
            <div key={s.key}>
              <span className="mb-1 flex items-center gap-1.5"><label className="text-[12px] text-fg-2">{s.label}</label><InfoButton title={s.label} d={s.details} /></span>
              {s.multiline
                ? <textarea className={inputCls + ' min-h-[90px] resize-y'} value={String(v)} placeholder={s.placeholder} onChange={(e) => onChange(s.key, e.target.value)} />
                : <input className={inputCls} value={String(v)} placeholder={s.placeholder} onChange={(e) => onChange(s.key, e.target.value)} />}
              {s.hint && <div className="mt-0.5 text-[10.5px] text-fg-3">{s.hint}</div>}
            </div>
          )
        })}
      </div>
      {schema.some((s) => s.hidden && s.details) && (
        <div className="rounded-[4px] border border-line px-2.5 py-2">
          <div className="mb-1 text-[10.5px] uppercase tracking-[0.08em] text-fg-3">Настройки на графике</div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">{schema.filter((s) => s.hidden && s.details).map((s) => <span key={s.key} className="flex items-center gap-1.5 text-[12px] text-fg-2">{s.label}<InfoButton title={s.label} d={s.details} /></span>)}</div>
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button variant="ghost" className="w-full border border-dashed border-line" onClick={onReset}>↺ Сбросить к дефолту</Button>
        <InfoButton title="Сбросить к дефолту" d={RESET_DETAILS} />
      </div>
    </div>
  )
}
