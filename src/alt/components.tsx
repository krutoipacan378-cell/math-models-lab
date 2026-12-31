/** Переиспользуемые компоненты раздела Alt Data: спарклайн, KPI-плитка, сортируемая таблица, боковая панель, подвал источника, ошибки, проверка ключей. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { fetchWithCache, type Cached, type FetchOpts } from './fetchWithCache'
import { useReloadPromise } from '../lib/refresh'
import { getKey, keyDoc, type KeyName } from './config'

/* ---------- формат ---------- */
const pad = (n: number) => String(n).padStart(2, '0')
/** Время в UTC: 2026-12-12 09:41:07 UTC */
export function fmtUTC(t: number | Date | null | undefined, withSec = true) {
  if (t == null) return '—'
  const d = new Date(t); if (Number.isNaN(+d)) return '—'
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${withSec ? ':' + pad(d.getUTCSeconds()) : ''} UTC`
}
/** Длительность: 45 с, 12 мин, 3 ч 5 мин, 2 дн 4 ч */
export function fmtDur(ms: number) {
  if (!Number.isFinite(ms)) return '—'
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} с`
  const m = Math.floor(s / 60); if (m < 60) return `${m} мин`
  const h = Math.floor(m / 60); if (h < 48) return `${h} ч ${m % 60} мин`
  return `${Math.floor(h / 24)} дн ${h % 24} ч`
}
export const fmtPct = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? '—' : (v > 0 ? '+' : '') + (v * 100).toFixed(d) + '%')
export const fmtNum = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }))
export const toneCls = (v: number | null | undefined) => (v == null || !Number.isFinite(v) || v === 0 ? 'alt-flat' : v > 0 ? 'alt-up' : 'alt-down')

/** Тикающее «сейчас» для задержек. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

/* ---------- загрузка данных ---------- */
export type DataState<T> = { status: 'loading' | 'ok' | 'error'; data: T | null; fetchedAt: number | null; fromCache: boolean; stale: boolean; staleReason?: string; error?: string; reload: () => void }

/** Загрузка через fetchWithCache + преобразование + автообновление. */
export function useAltData<R, T = R>(url: string | null, ttlMs: number, map?: (raw: R) => T, opts?: FetchOpts & { refreshMs?: number }): DataState<T> {
  const [st, setSt] = useState<Omit<DataState<T>, 'reload'>>({ status: 'loading', data: null, fetchedAt: null, fromCache: false, stale: false })
  const [tick, setTick] = useState(0), force = useRef(false)
  const reload = useCallback(() => { force.current = true; setTick((x) => x + 1) }, []), done = useReloadPromise(reload)
  const mapRef = useRef(map); mapRef.current = map
  useEffect(() => {
    if (!url) { done(true); return }
    let alive = true
    setSt((s) => ({ ...s, status: s.data ? s.status : 'loading', error: undefined }))
    fetchWithCache<R>(url, ttlMs, { ...opts, force: force.current }).then(
      (r: Cached<R>) => { done(!r.stale); if (!alive) return; try { const data = mapRef.current ? mapRef.current(r.data) : (r.data as unknown as T); setSt({ status: 'ok', data, fetchedAt: r.fetchedAt, fromCache: r.fromCache, stale: r.stale, staleReason: r.staleReason }) } catch (e) { setSt({ status: 'error', data: null, fetchedAt: null, fromCache: false, stale: false, error: 'неожиданный формат ответа: ' + (e as Error).message }) } },
      (e: Error) => { done(false); if (alive) setSt({ status: 'error', data: null, fetchedAt: null, fromCache: false, stale: false, error: e.message }) },
    )
    force.current = false
    return () => { alive = false }
  }, [url, ttlMs, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!opts?.refreshMs) return
    const t = setInterval(() => { if (document.visibilityState === 'visible') setTick((x) => x + 1) }, opts.refreshMs)
    return () => clearInterval(t)
  }, [opts?.refreshMs])
  return { ...st, reload }
}

/* ---------- спарклайн ---------- */
export function Sparkline({ data, width = 96, height = 24, tone = 'auto', fill = true }: { data: number[]; width?: number; height?: number; tone?: 'auto' | 'accent' | 'neutral'; fill?: boolean }) {
  const v = data.filter(Number.isFinite)
  if (v.length < 2) return <svg width={width} height={height} aria-hidden />
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1
  const pts = v.map((x, i) => [(i / (v.length - 1)) * (width - 2) + 1, height - 2 - ((x - lo) / span) * (height - 4)] as const)
  const d = pts.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join('')
  const col = tone === 'accent' ? 'var(--alt-accent)' : tone === 'neutral' ? 'var(--alt-fg-2)' : v[v.length - 1] >= v[0] ? 'var(--alt-up)' : 'var(--alt-down)'
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="block">
      {fill && <path d={`${d}L${pts[pts.length - 1][0].toFixed(1)} ${height}L${pts[0][0].toFixed(1)} ${height}Z`} fill={col} opacity={0.1} />}
      <path d={d} fill="none" stroke={col} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={1.6} fill={col} />
    </svg>
  )
}

/* ---------- KPI-плитка ---------- */
export function KpiTile({ label, value, change, changeLabel, spark, sub, tone = 'updown' }: {
  label: ReactNode; value: ReactNode; change?: number | null; changeLabel?: string; spark?: number[]; sub?: ReactNode; tone?: 'updown' | 'neutral'
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-[var(--alt-panel)] px-3 py-2.5">
      <div className="alt-cap truncate">{label}</div>
      <div className="flex items-end justify-between gap-2">
        <div className="num truncate text-[22px] leading-none font-medium tracking-tight text-[var(--alt-fg)]">{value}</div>
        {spark && <Sparkline data={spark} width={78} height={22} tone={tone === 'neutral' ? 'accent' : 'auto'} />}
      </div>
      <div className="num flex items-center gap-2 text-[11px]">
        {change !== undefined && <span className={tone === 'neutral' ? 'alt-acc' : toneCls(change)}>{change == null ? '—' : (change > 0 ? '▲ ' : change < 0 ? '▼ ' : '') + fmtPct(change, 1)}</span>}
        {changeLabel && <span className="text-[var(--alt-fg-3)]">{changeLabel}</span>}
        {sub && <span className="truncate text-[var(--alt-fg-3)]">{sub}</span>}
      </div>
    </div>
  )
}

/* ---------- сортируемая таблица со спарклайнами ---------- */
export type Col<T> = {
  key: string; label: ReactNode; title?: string
  /** значение для сортировки (и отображения, если нет render) */
  get?: (r: T) => number | string | null | undefined
  render?: (r: T) => ReactNode
  spark?: (r: T) => number[]
  align?: 'l' | 'r'; width?: number | string; mono?: boolean
}
export function DataTable<T>({ rows, cols, rowKey, onRow, selected, initialSort, maxHeight, empty = 'Нет данных' }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; onRow?: (r: T) => void; selected?: string | null
  initialSort?: { key: string; dir: 'asc' | 'desc' }; maxHeight?: number; empty?: ReactNode
}) {
  const [sort, setSort] = useState(initialSort ?? null)
  const sorted = useMemo(() => {
    const c = sort && cols.find((x) => x.key === sort.key)
    if (!c?.get) return rows
    const k = sort!.dir === 'asc' ? 1 : -1
    return rows.slice().sort((a, b) => {
      const x = c.get!(a), y = c.get!(b)
      const nx = x == null || (typeof x === 'number' && !Number.isFinite(x)), ny = y == null || (typeof y === 'number' && !Number.isFinite(y))
      if (nx || ny) return nx === ny ? 0 : nx ? 1 : -1 // пустые всегда внизу
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ru')) * k
    })
  }, [rows, cols, sort])
  const click = (c: Col<T>) => { if (!c.get) return; setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key: c.key, dir: typeof c.get!(rows[0]) === 'string' ? 'asc' : 'desc' })) }
  return (
    <div className="overflow-auto" style={maxHeight ? { maxHeight } : undefined}>
      <table className="alt-table">
        <thead>
          <tr>{cols.map((c) => (
            <th key={c.key} className={c.align === 'r' ? 'r' : ''} style={{ width: c.width, cursor: c.get ? 'pointer' : 'default' }} title={c.title ?? (c.get ? 'Сортировать' : undefined)} onClick={() => click(c)}
              aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
              {c.label}{sort?.key === c.key && <span className="alt-acc"> {sort.dir === 'asc' ? '▲' : '▼'}</span>}
            </th>))}</tr>
        </thead>
        <tbody>
          {sorted.length ? sorted.map((r) => {
            const k = rowKey(r)
            return (
              <tr key={k} aria-selected={selected === k} onClick={() => onRow?.(r)} tabIndex={onRow ? 0 : undefined} onKeyDown={(e) => { if (e.key === 'Enter') onRow?.(r) }}>
                {cols.map((c) => (
                  <td key={c.key} className={(c.align === 'r' ? 'r ' : '') + (c.mono !== false ? 'num' : '')}>
                    {c.spark ? <Sparkline data={c.spark(r)} width={88} height={18} fill={false} /> : c.render ? c.render(r) : String(c.get?.(r) ?? '—')}
                  </td>))}
              </tr>
            )
          }) : <tr><td colSpan={cols.length} className="py-4 text-center text-[var(--alt-fg-3)]">{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

/* ---------- боковая панель деталей ---------- */
export function SidePanel({ open, title, subtitle, onClose, children }: { open: boolean; title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 z-[44] bg-black/50 sm:bg-black/20" onClick={onClose} aria-hidden />
      <aside className="alt-side" role="dialog" aria-label={typeof title === 'string' ? title : 'Детали'}>
        <div className="flex items-start gap-3 border-b border-[var(--alt-line-2)] px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-medium text-[var(--alt-fg)]">{title}</div>
            {subtitle && <div className="alt-cap mt-1 truncate">{subtitle}</div>}
          </div>
          <button type="button" className="alt-btn touch-hit" onClick={onClose} aria-label="Закрыть">✕ ESC</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </aside>
    </>
  )
}
export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return <div className="alt-kv">{rows.map(([k, v], i) => [<div key={i + 'k'} className="alt-kv-k">{k}</div>, <div key={i + 'v'} className="num min-w-0 break-words">{v}</div>])}</div>
}

/* ---------- панель с заголовком ---------- */
export function Box({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={'alt-box min-w-0 ' + className}>
      {(title || right) && <div className="alt-box-h"><span className="alt-cap">{title}</span><div className="ml-auto flex items-center gap-2">{right}</div></div>}
      {children}
    </section>
  )
}

/* ---------- состояния ---------- */
export function ErrorBox({ source, error, onRetry }: { source: string; error?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border border-[var(--alt-down)]/40 bg-[var(--alt-down)]/5 px-3 py-3 text-[12px]">
      <span className="alt-live off" />
      <span><b className="font-medium text-[var(--alt-fg)]">Источник недоступен</b><span className="text-[var(--alt-fg-2)]"> · {source}{error ? ` · ${error}` : ''}</span></span>
      <span className="text-[var(--alt-fg-3)]">Данные не показываются, чтобы не подменять их выдуманными.</span>
      {onRetry && <button type="button" className="alt-btn ml-auto" onClick={onRetry}>Повторить</button>}
    </div>
  )
}
export function Loading({ what }: { what: string }) {
  return <div className="num px-3 py-6 text-center text-[11px] tracking-[0.1em] text-[var(--alt-fg-3)] uppercase">Загрузка · {what}…</div>
}
export function StaleNote({ st }: { st: Pick<DataState<unknown>, 'stale' | 'staleReason' | 'fetchedAt'> }) {
  if (!st.stale) return null
  return <div className="border border-[var(--alt-warn)]/40 bg-[var(--alt-warn)]/5 px-3 py-2 text-[11.5px] text-[var(--alt-warn)]">Источник сейчас недоступен ({st.staleReason}). Показана последняя сохранённая копия от {fmtUTC(st.fetchedAt)}.</div>
}

/* ---------- ключи ---------- */
/** Показывает детей, только если все ключи заданы в config.js; иначе — понятная инструкция. */
export function KeyGate({ keys, children }: { keys: KeyName[]; children: ReactNode }) {
  const missing = keys.filter((k) => !getKey(k))
  if (!missing.length) return <>{children}</>
  return (
    <div className="alt-box px-4 py-4 text-[12.5px]">
      {missing.map((k) => { const d = keyDoc(k); return (
        <div key={k} className="mb-2 last:mb-0">
          <div className="text-[var(--alt-fg)]">Добавь ключ <span className="num alt-acc">{k}</span> в <span className="num">config.js</span></div>
          <div className="mt-0.5 text-[var(--alt-fg-3)]">Бесплатно: <a className="alt-acc hover:underline" href={d.where} target="_blank" rel="noopener noreferrer">{d.where.replace(/^https:\/\//, '')}</a> — {d.how}</div>
        </div>) })}
    </div>
  )
}

/* ---------- подвал: источник, обновление, задержка ---------- */
export type SourceInfo = {
  name: string; href?: string
  /** время, на которое актуальны данные (метка источника), мс */
  dataTime?: number | null
  /** когда мы забрали данные, мс */
  fetchedAt?: number | null
  /** описание задержки источника, напр. «реальное время, ~1–5 мин» */
  delayNote?: string
  status?: 'ok' | 'stale' | 'error' | 'loading' | 'planned'
}
export function SourceBar({ sources }: { sources: SourceInfo[] }) {
  const now = useNow(1000)
  return (
    <footer className="num mt-4 border-t border-[var(--alt-line)] pt-2 text-[10.5px] text-[var(--alt-fg-3)]">
      {sources.map((s, i) => (
        <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1">
          <span className="flex items-center gap-1.5">
            <span className={'alt-live ' + (s.status === 'error' ? 'off' : s.status === 'stale' || s.status === 'planned' || s.status === 'loading' ? 'stale' : '')} />
            <span className="alt-cap !tracking-[0.1em]">Источник</span>
            {s.href ? <a href={s.href} target="_blank" rel="noopener noreferrer" className="text-[var(--alt-fg-2)] hover:text-[var(--alt-accent)]">{s.name}</a> : <span className="text-[var(--alt-fg-2)]">{s.name}</span>}
          </span>
          <span><span className="alt-cap !tracking-[0.1em]">Обновлено</span> <span className="text-[var(--alt-fg-2)]">{s.status === 'planned' ? 'нет данных' : fmtUTC(s.dataTime ?? s.fetchedAt ?? null)}</span></span>
          <span><span className="alt-cap !tracking-[0.1em]">Задержка</span> <span className="text-[var(--alt-fg-2)]">{s.dataTime ? fmtDur(now - s.dataTime) : '—'}</span>{s.delayNote && <span> · {s.delayNote}</span>}</span>
          {s.fetchedAt != null && s.dataTime != null && <span><span className="alt-cap !tracking-[0.1em]">Получено</span> <span className="text-[var(--alt-fg-2)]">{fmtUTC(s.fetchedAt)}</span></span>}
        </div>
      ))}
    </footer>
  )
}
