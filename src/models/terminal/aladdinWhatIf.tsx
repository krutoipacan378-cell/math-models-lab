/**
 * Мини-Aladdin: проверка сделки до покупки («что будет с риском») и свои шоки рынка.
 * Всё считается по реальным дневным доходностям; «до» и «после» — на одном и том же отрезке истории.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { assetById } from '../../lib/assets'
import { useSeriesMany, fmtDate, type Series } from '../../lib/marketData'
import { align, covMatrix, pVar, riskContrib } from '../../lib/portfolio'
import { load, save, usePersistentState } from '../../lib/storage'
import { mean, quantile } from '../../lib/stats'
import { pct } from '../../lib/format'
import { Button, NumInput, Note, Panel, Segmented, inputCls } from '../../components/ui'
import { DATA_ASSETS } from './backtest.model'

export type WPos = { id: string; amount: number; cost: number | null }
const usd = (v: number) => (!Number.isFinite(v) ? '—' : (v <= -0.5 ? '−$' : '$') + Math.abs(v).toLocaleString('ru-RU', { maximumFractionDigits: 0 }))
const tk = (id: string) => assetById(id)?.ticker.split(' ')[0] ?? id.toUpperCase()
const FACTORS = [{ id: 'spy', name: 'Акции США (SPY)', min: -50 }, { id: 'ust', name: 'Облигации 7–10 лет (IEF)', min: -25 }, { id: 'gold', name: 'Золото', min: -40 }, { id: 'btc', name: 'Биткоин', min: -80 }] as const
const SHOCKS: { name: string; v: number[] }[] = [
  { name: 'Акции −20%', v: [-20, 0, 0, 0] }, { name: 'Рост ставок: облигации −10%', v: [0, -10, 0, 0] }, { name: 'Биткоин −50%', v: [0, 0, 0, -50] },
  { name: 'Всё вниз', v: [-25, -8, -10, -50] }, { name: 'Рост', v: [15, 2, 5, 40] },
]

/** МНК: доходность актива на 4 фактора сразу (с константой). Возвращает беты и R². */
export function regress(y: number[], X: number[][]) {
  const n = X.length, my = mean(y), mx = X.map(mean), T = y.length
  const A = X.map((a, i) => [...X.map((b, j) => { let s = 0; for (let k = 0; k < T; k++) s += (a[k] - mx[i]) * (b[k] - mx[j]); return s }), (() => { let s = 0; for (let k = 0; k < T; k++) s += (a[k] - mx[i]) * (y[k] - my); return s })()])
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    const tmp = A[c]; A[c] = A[p]; A[p] = tmp
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k] }
  }
  const b = A.map((r, i) => r[n] / r[i])
  let sse = 0, sst = 0
  for (let k = 0; k < T; k++) { const d = y[k] - my; let e = d; for (let i = 0; i < n; i++) e -= b[i] * (X[i][k] - mx[i]); sse += e * e; sst += d * d }
  return { b, r2: sst > 0 ? 1 - sse / sst : NaN }
}

export function applyTrade(pos: WPos[], id: string, side: 'buy' | 'sell', amount: number): WPos[] {
  const cur = pos.find((x) => x.id === id)
  if (side === 'buy') return cur ? pos.map((x) => (x.id === id ? { ...x, amount: x.amount + amount } : x)) : [...pos, { id, amount, cost: null }]
  return pos.map((x) => (x.id === id ? { ...x, amount: x.amount - amount } : x)).filter((x) => x.amount > 0.5)
}

export function riskOf(pos: WPos[], ids: string[], R: number[][], spy: number[]) {
  const nav = pos.reduce((a, x) => a + x.amount, 0), w = ids.map((id) => (pos.find((x) => x.id === id)?.amount ?? 0) / nav), T = spy.length
  const C = covMatrix(R).C, port = Array.from({ length: T }, (_, k) => w.reduce((a, v, i) => a + v * R[i][k], 0))
  const s = port.slice().sort((a, b) => a - b), ms = mean(spy), mp = mean(port)
  let c = 0, v = 0; for (let k = 0; k < T; k++) { c += (port[k] - mp) * (spy[k] - ms); v += (spy[k] - ms) ** 2 }
  let eq = 1, pk = 1, mdd = 0; for (const x of port) { eq *= 1 + x; pk = Math.max(pk, eq); mdd = Math.min(mdd, eq / pk - 1) }
  const rc = riskContrib(C, w), top = (a: number[]) => a.reduce((b, x, i) => (x > a[b] ? i : b), 0), one = ids.map((id, i) => (['index', 'bond'].includes(assetById(id)?.group ?? '') ? 0 : w[i])), iw = top(one), ir = top(rc)
  return { nav, vol: Math.sqrt(pVar(C, w)), var95: -quantile(s, 0.05, true), es95: -mean(s.slice(0, Math.max(1, Math.floor(T * 0.05)))), beta: c / v, mdd, topW: one[iw], topWId: ids[iw], topRc: rc[ir], topRcId: ids[ir] }
}

export function WhatIf({ pos, years, onApply }: { pos: WPos[]; years: number; onApply: (p: WPos[]) => void }) {
  const [init] = useState(() => { const x = load<{ id: string; side: 'buy' | 'sell' } | null>('whatif', null); return x && DATA_ASSETS.some((a) => a.id === x.id) ? x : null })
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (init) { save('whatif', null); box.current?.scrollIntoView({ block: 'center' }) } }, [init])
  const nav = pos.reduce((a, x) => a + x.amount, 0)
  const [id, setId] = useState(init?.id ?? 'nvda'), [side, setSide] = useState<'buy' | 'sell'>(init?.side ?? 'buy'), [amount, setAmount] = useState(Math.max(100, Math.round(nav * 0.05 / 100) * 100))
  const [lim, setLim] = usePersistentState('al:limits', { w: 25, rc: 35, v: 2.5 })
  const have = pos.find((x) => x.id === id)?.amount ?? 0, amt = side === 'sell' ? Math.min(amount, have) : amount
  const ids = useMemo(() => [...new Set([...pos.map((x) => x.id), id])], [pos, id])
  const M = useSeriesMany(useMemo(() => [...new Set([...ids, 'spy'])], [ids]))
  const next = useMemo(() => applyTrade(pos, id, side, amt), [pos, id, side, amt])
  const calc = useMemo(() => {
    const D = M.data
    if (!D || ids.some((x) => !D[x]) || !D.spy || !next.length || !(amt > 0)) return null
    const all = [...new Set([...ids, 'spy'])], A = align(all, D as Record<string, Series>, D.spy, years), R = ids.map((x) => A.R[all.indexOf(x)]), spy = A.R[all.indexOf('spy')]
    if (spy.length < 60) return null
    return { a: riskOf(pos, ids, R, spy), b: riskOf(next, ids, R, spy), from: A.dates[0], n: spy.length }
  }, [M.data, ids, pos, next, amt, years])
  const row = (name: string, a: number, b: number, f: (v: number) => string, extra = '', worseUp = true) => {
    const d = b - a, same = f(a) === f(b)
    return <tr key={name} className="border-t border-line"><td className="py-1.5 pr-3">{name}{extra && <span className="text-fg-3"> · {extra}</span>}</td><td className="num pr-3 text-right text-fg-2">{f(a)}</td><td className="num pr-3 text-right">{f(b)}</td><td className={'num text-right ' + (same ? 'text-fg-3' : (d > 0) === worseUp ? 'text-bad' : 'text-good')}>{same ? '=' : d > 0 ? '▲' : '▼'}</td></tr>
  }
  const p1 = (v: number) => pct(v, 1), p2 = (v: number) => pct(v, 2)
  const checks = calc ? [
    { ok: calc.b.topW * 100 <= lim.w, t: `самая большая позиция (без фондов) ${tk(calc.b.topWId)} — ${p1(calc.b.topW)}, лимит ${lim.w}%` },
    { ok: calc.b.topRc * 100 <= lim.rc, t: `главный источник риска ${tk(calc.b.topRcId)} — ${p1(calc.b.topRc)}, лимит ${lim.rc}%` },
    { ok: calc.b.var95 * 100 <= lim.v, t: `возможный убыток за день (VaR 95%) ${p2(calc.b.var95)}, лимит ${String(lim.v).replace('.', ',')}%` },
  ] : []
  return (
    <div ref={box} className="al-whatif"><Panel title="Проверка сделки до покупки">
      <div className="flex flex-wrap items-end gap-2">
        <Segmented value={side} onChange={setSide} options={[{ value: 'buy', label: 'Купить' }, { value: 'sell', label: 'Продать' }]} />
        <select className={inputCls + ' !w-auto max-w-[220px]'} value={id} onChange={(e) => setId(e.target.value)} aria-label="Актив сделки">{DATA_ASSETS.map((a) => <option key={a.id} value={a.id}>{a.ticker.split(' ')[0]} · {a.name}</option>)}</select>
        <label className="flex items-center gap-1.5 text-[12px] text-fg-2">на $<span className="w-28"><NumInput value={amount} min={0} step={100} onChange={(v) => setAmount(Math.max(0, v))} /></span></label>
        <Button variant="primary" disabled={!calc} onClick={() => onApply(next)}>Внести в портфель</Button>
      </div>
      {side === 'sell' && !have ? <div className="mt-3"><Note tone="warn">{tk(id)} нет в портфеле, продавать нечего.</Note></div>
        : side === 'sell' && amount > have ? <div className="mt-3"><Note>В портфеле только {usd(have)}, считаю продажу всей позиции.</Note></div> : null}
      {M.loading ? <div className="py-5 text-[12.5px] text-fg-3">Загрузка цен…</div> : !calc ? (side === 'buy' || have > 0) && <div className="mt-3"><Note tone="warn">Не хватает данных для расчёта: нужны цены всех позиций минимум за 60 дней и сумма больше нуля.</Note></div> : (
        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="overflow-x-auto"><table className="w-full text-[12.5px]">
            <thead className="text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><th className="py-1 text-left font-medium">Показатель</th><th className="pr-3 text-right font-medium">Сейчас</th><th className="pr-3 text-right font-medium">После</th><th /></tr></thead>
            <tbody>
              {row('Стоимость портфеля', calc.a.nav, calc.b.nav, usd, '', false)}
              {row('Волатильность в год', calc.a.vol, calc.b.vol, p1)}
              {row('Убыток в плохой день', calc.a.var95 * calc.a.nav, calc.b.var95 * calc.b.nav, usd, 'VaR 95%')}
              {row('Средний убыток в 5% худших дней', calc.a.es95 * calc.a.nav, calc.b.es95 * calc.b.nav, usd)}
              {row('Чувствительность к рынку', calc.a.beta, calc.b.beta, (v) => v.toFixed(2).replace('.', ','), 'бета к SPY')}
              {row('Худшая просадка за период', -calc.a.mdd, -calc.b.mdd, p1)}
            </tbody>
          </table></div>
          <div>
            <div className="mb-2 text-[11px] font-medium text-fg-2">Лимиты после сделки</div>
            <ul className="al-lims space-y-1.5 text-[12.5px]">{checks.map((c) => <li key={c.t} className="flex gap-2"><span className={'num w-4 flex-none ' + (c.ok ? 'text-good' : 'text-bad')}>{c.ok ? '✓' : '✕'}</span><span className={c.ok ? 'text-fg-2' : 'text-fg'}>{c.t}</span></li>)}</ul>
            <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-fg-3">{([['w', 'доля, %', 5], ['rc', 'риск, %', 5], ['v', 'VaR, %', 0.5]] as const).map(([k, n, st]) => <label key={k}>{n}<span className="mt-1 block w-20"><NumInput value={lim[k]} min={0} step={st} onChange={(v) => setLim({ ...lim, [k]: v })} /></span></label>)}</div>
          </div>
        </div>
      )}
      {calc && <div className="mt-3 text-[11px] text-fg-3">Покупка — на новые деньги, при продаже деньги уходят из портфеля. Период расчёта: с {fmtDate(calc.from)}, {calc.n} торговых дней{calc.n < years * 200 ? ' (короче обычного: у одного из активов мало истории)' : ''}.</div>}
    </Panel></div>
  )
}

export function Shocks({ pos, years }: { pos: WPos[]; years: number }) {
  const [v, setV] = useState<number[]>(SHOCKS[0].v), nav = pos.reduce((a, x) => a + x.amount, 0)
  const all = useMemo(() => [...new Set([...pos.map((x) => x.id), ...FACTORS.map((f) => f.id)])], [pos])
  const M = useSeriesMany(all)
  const fit = useMemo(() => {
    const D = M.data
    if (!D || all.some((x) => !D[x])) return null
    const A = align(all, D as Record<string, Series>, D.spy!, years), F = FACTORS.map((f) => A.R[all.indexOf(f.id)])
    if (F[0].length < 60) return null
    const port = F[0].map((_, k) => pos.reduce((a, x) => a + (x.amount / nav) * A.R[all.indexOf(x.id)][k], 0))
    return { rows: pos.map((x) => ({ ...x, ...regress(A.R[all.indexOf(x.id)], F) })), r2: regress(port, F).r2, from: A.dates[0] }
  }, [M.data, all, pos, years, nav])
  const res = fit?.rows.map((x) => { const r = Math.max(-1, x.b.reduce((a, b, i) => a + (b * v[i]) / 100, 0)); return { ...x, r, usd: r * x.amount } }).sort((a, b) => a.usd - b.usd)
  const tot = res?.reduce((a, x) => a + x.usd, 0) ?? NaN, mx = Math.max(1, ...(res ?? []).map((x) => Math.abs(x.usd)))
  return (
    <div className="al-shocks"><Panel title="Что если рынок резко двинется">
      <div className="flex flex-wrap gap-1.5">{SHOCKS.map((s) => <Button key={s.name} active={s.v.every((x, i) => x === v[i])} onClick={() => setV(s.v)}>{s.name}</Button>)}</div>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">{FACTORS.map((f, i) => <label key={f.id} className="block text-[12.5px]"><span className="flex justify-between"><span className="text-fg-2">{f.name}</span><span className={'num ' + (v[i] < 0 ? 'text-bad' : v[i] > 0 ? 'text-good' : 'text-fg-3')}>{v[i] > 0 ? '+' : v[i] < 0 ? '−' : ''}{Math.abs(v[i])}%</span></span>
          <input type="range" className="mt-1 w-full accent-[var(--accent)]" min={f.min} max={-f.min} step={1} value={v[i]} onChange={(e) => setV(v.map((x, k) => (k === i ? Number(e.target.value) : x)))} /></label>)}</div>
        {M.loading ? <div className="text-[12.5px] text-fg-3">Загрузка цен…</div> : !fit || !res ? <Note tone="warn">Не хватает данных для расчёта.</Note> : (
          <div>
            <div className="mb-3 flex items-baseline gap-3"><span className={'al-tot num text-[28px] font-medium leading-none ' + (tot < 0 ? 'text-bad' : 'text-good')}>{usd(tot)}</span><span className="num text-[13px] text-fg-2">{(tot / nav >= 0 ? '+' : '−') + pct(Math.abs(tot / nav), 1)} портфеля</span></div>
            <ul className="space-y-1.5">{res.map((x) => <li key={x.id} className="grid grid-cols-[56px_minmax(0,1fr)_72px_56px] items-center gap-2 text-[12px]"><span className="font-medium">{tk(x.id)}</span><span className="relative h-2 rounded bg-surface-2"><span className={'absolute inset-y-0 left-0 rounded ' + (x.usd < 0 ? 'bg-bad' : 'bg-good')} style={{ width: (Math.abs(x.usd) / mx) * 100 + '%' }} /></span><span className="num text-right">{usd(x.usd)}</span><span className="num text-right text-fg-3">{Math.abs(x.r) < 0.005 ? '0%' : (x.r > 0 ? '+' : '−') + pct(Math.abs(x.r), 0)}</span></li>)}</ul>
          </div>
        )}
      </div>
      {fit && <div className="mt-3 text-[11px] text-fg-3">Оценка по связям активов с четырьмя рынками начиная с {fmtDate(fit.from)} Они объясняют {pct(fit.r2, 0)} дневных колебаний портфеля, остальное — события самих компаний. Факторы двигаются независимо: если сдвинуть только акции, остальные считаются неизменными. В кризис связи обычно становятся сильнее, и реальный убыток может быть больше.</div>}
    </Panel></div>
  )
}
