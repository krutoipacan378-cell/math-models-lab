import type { ParamSpec, ParamValue, Params, Preset } from '../models/types'
import { inputCls } from './ui'
import { useState, type CSSProperties } from 'react'
import { Ico } from './RunControls'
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
  const at = sMax > sMin ? Math.min(1, Math.max(0, (toSlider(value) - sMin) / (sMax - sMin))) : 0
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <Name spec={spec} unit={spec.unit} />
        <input
          className="pp-val num" inputMode="decimal" aria-label={spec.label + ', значение'}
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
      <input type="range" className="pp-range" style={fill(at)} min={sMin} max={sMax} step={sStep} value={toSlider(value)} aria-label={spec.label}
        onChange={(e) => onChange(fromSlider(parseFloat(e.target.value)))} />
      {spec.hint && <p className="pp-hint">{spec.hint}</p>}
    </div>
  )
}

/** Закрашенная часть дорожки: до центра бегунка (16 px), доля f от 0 до 1. */
export const fill = (f: number) => ({ '--p': `calc(8px + (100% - 16px) * ${f.toFixed(4)})` }) as CSSProperties

function Name({ spec, unit }: { spec: ParamSpec; unit?: string }) {
  const text = spec.label + (unit ? ` (${unit})` : ''), cut = text.lastIndexOf(' ') + 1
  return <span className="pp-name" title={spec.hint}>{text.slice(0, cut)}<span className="whitespace-nowrap">{text.slice(cut)}<InfoButton title={spec.label} d={spec.details} /></span></span>
}

export function ParamPanel({ schema, params, onChange, onReset, presets, onPreset }: {
  schema: ParamSpec[]; params: Params; onChange: (k: string, v: ParamValue) => void; onReset: () => void; presets: Preset[]; onPreset: (p: Preset) => void
}) {
  const activePreset = presets.find((p) => Object.entries(p.params).every(([k, v]) => params[k] === v))
  const onChart = schema.filter((s) => s.hidden && s.details)
  return (
    <div className="pp">
      {presets.length > 0 && (
        <div>
          <div className="pp-name mb-2"><span>Пресеты<InfoButton title="Пресеты" d={PRESETS_DETAILS} /></span></div>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => <button key={p.name} type="button" className="chip" aria-pressed={activePreset?.name === p.name} onClick={() => onPreset(p)} title={p.note}>{p.name}</button>)}
          </div>
          {activePreset?.note && <p className="pp-hint mt-2">{activePreset.note}</p>}
        </div>
      )}
      <div className="pp-list">
        {schema.filter((s) => !s.hidden && (!s.showIf || s.showIf(params))).map((s) => {
          const v = params[s.key]
          if (s.kind === 'number') return <NumberParam key={s.key} spec={s} value={Number(v)} onChange={(x) => onChange(s.key, x)} />
          if (s.kind === 'select') return (
            <div key={s.key}>
              <div className="mb-1.5"><Name spec={s} /></div>
              <select className="pp-select" aria-label={s.label} value={String(v)} onChange={(e) => onChange(s.key, e.target.value)}>
                {s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {s.hint && <p className="pp-hint mt-1.5">{s.hint}</p>}
            </div>
          )
          if (s.kind === 'boolean') return (
            <label key={s.key} className="pp-check">
              <Name spec={s} />
              <input type="checkbox" className="pp-sw" checked={Boolean(v)} onChange={(e) => onChange(s.key, e.target.checked)} />
            </label>
          )
          return (
            <div key={s.key}>
              <div className="mb-1.5"><Name spec={s} /></div>
              {s.multiline
                ? <textarea aria-label={s.label} className={inputCls + ' min-h-[96px] resize-y leading-relaxed'} value={String(v)} placeholder={s.placeholder} onChange={(e) => onChange(s.key, e.target.value)} />
                : <input aria-label={s.label} className={inputCls} value={String(v)} placeholder={s.placeholder} onChange={(e) => onChange(s.key, e.target.value)} />}
              {s.hint && <p className="pp-hint mt-1.5">{s.hint}</p>}
            </div>
          )
        })}
      </div>
      {onChart.length > 0 && (
        <div>
          <p className="pp-hint mb-1.5">Настройки на графике</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">{onChart.map((s) => <Name key={s.key} spec={s} />)}</div>
        </div>
      )}
      <div className="pp-reset">
        <button type="button" className="btn btn-ghost" onClick={onReset}><Ico d="reset" />Сбросить к дефолту</button>
        <InfoButton title="Сбросить к дефолту" d={RESET_DETAILS} />
      </div>
    </div>
  )
}
