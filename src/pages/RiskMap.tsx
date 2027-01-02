import { useMemo, useState } from 'react'
import { Panel } from '../components/ui'
import { useCanvas } from '../hooks/useCanvas'
import { usePalette, useTheme } from '../hooks/useTheme'
import { FONT } from '../lib/font'
import { assetById, REGISTRY, type AssetGroup } from '../lib/assets'
import { fmtDate, useSeriesMany } from '../lib/marketData'
import { load, save } from '../lib/storage'
import { pc, setAsset, spc } from '../quant/data'
import { corr, onDates, riskRow, type Row } from './riskcalc'

const ORDER: AssetGroup[] = ['crypto', 'stock', 'index', 'commodity', 'bond'], IDS = REGISTRY.map((a) => a.id), num = (x: number) => x.toFixed(2).replace('.', ',').replace('-', '−')
const name = (id: string) => assetById(id)!.name.replace(/ \(.*\)$/, ''), tick = (id: string) => assetById(id)!.ticker.split(' ')[0]

export type Risk = { ids: string[]; m: (number | null)[][]; rows: Row[]; from: string; to: string; facts: [string, string][] }
/** Корреляции и риск всех активов реестра за 252 последних торговых дня. */
export function useRisk() {
  const M = useSeriesMany(IDS)
  const risk = useMemo<Risk | null>(() => {
    const d = M.data, spy = d?.spy; if (!d || !spy) return null
    const dates = spy.t.slice(-253), ref = onDates(spy, dates), ret = new Map<string, Float64Array>(), rows: Row[] = []
    for (const id of IDS) { const s = d[id], r = s && riskRow(id, s, dates, ref); if (s && r) { rows.push(r); ret.set(id, onDates(s, dates)) } }
    const avg = new Map([...ret.keys()].map((i) => { const g = assetById(i)!.group, v = [...ret.keys()].filter((j) => j !== i && assetById(j)!.group === g).map((j) => corr(ret.get(i)!, ret.get(j)!)?.r ?? 0); return [i, v.reduce((a, x) => a + x, 0) / (v.length || 1)] }))
    const ids = [...ret.keys()].sort((a, b) => ORDER.indexOf(assetById(a)!.group) - ORDER.indexOf(assetById(b)!.group) || avg.get(b)! - avg.get(a)!)
    const m = ids.map((a, i) => ids.map((b, j) => (i === j ? 1 : corr(ret.get(a)!, ret.get(b)!)?.r ?? null)))
    const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b, k) => ({ a, b, r: m[i][i + 1 + k] }))).filter((p): p is { a: string; b: string; r: number } => p.r !== null).sort((x, y) => y.r - x.r), hi = pairs[0], lo = pairs[pairs.length - 1]
    const k = ids.indexOf('spy'), far = ids.map((id, i) => ({ id, r: m[i][k] })).filter((x): x is { id: string; r: number } => x.id !== 'spy' && x.r !== null).sort((x, y) => Math.abs(x.r) - Math.abs(y.r))[0]
    const by = (f: (r: Row) => number) => [...rows].sort((a, b) => f(b) - f(a))[0], wild = by((r) => r.vol), calm = by((r) => -r.vol), deep = by((r) => -r.dd)
    return { ids, m, rows, from: dates[0], to: dates[dates.length - 1], facts: [[`${name(hi.a)} и ${name(hi.b)}`, `ходят вместе сильнее всех, корреляция ${num(hi.r)}`], [`${name(lo.a)} и ${name(lo.b)}`, `${lo.r < 0 ? 'чаще расходятся' : 'связаны слабее всех'}, корреляция ${num(lo.r)}`], [name(far.id), `меньше всех зависит от S&P 500, корреляция ${num(far.r)}`], [name(wild.id), `самый беспокойный, волатильность ${pc(wild.vol, 0)} в год`], [name(calm.id), `самый спокойный, волатильность ${pc(calm.vol, 0)} в год`], [name(deep.id), `дальше всех от годового максимума, ${pc(deep.dd, 0)}`]] }
  }, [M.data])
  return { risk, loading: M.loading, error: M.error }
}

const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.trim().slice(i, i + 2), 16))
/** Карта связей: синее ходит вместе, красное врозь. Нажатие открывает сравнение пары. */
export function CorrMap({ k }: { k: Risk }) {
  const pal = usePalette(), theme = useTheme(), [on, setOn] = useState<[number, number] | null>(null), n = k.ids.length
  const ramp = useMemo(() => { const cs = getComputedStyle(document.documentElement); return Array.from({ length: 9 }, (_, i) => hex(cs.getPropertyValue('--v' + i))) }, [theme])
  const color = (r: number) => { const x = ((r + 1) / 2) * 8, i = Math.min(7, Math.floor(x)), u = x - i; return `rgb(${[0, 1, 2].map((c) => Math.round(ramp[i][c] + (ramp[i + 1][c] - ramp[i][c]) * u)).join(',')})` }
  const geo = (w: number, h: number) => { const L = 60, B = 58, c = Math.min((w - L) / n, (h - B) / n); return { L, c } }
  const { ref, size } = useCanvas((ctx, w, h) => {
    const { L, c } = geo(w, h), g = c > 12 ? 1.5 : 1; ctx.clearRect(0, 0, w, h); ctx.font = '13px ' + FONT
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = k.m[i][j], dim = on && on[0] !== i && on[1] !== j; ctx.globalAlpha = dim ? 0.45 : 1; ctx.fillStyle = v === null ? pal.grid : color(v); ctx.beginPath(); ctx.roundRect(L + j * c, i * c, c - g, c - g, Math.min(4, c / 5)); ctx.fill() }
    ctx.globalAlpha = 1
    for (let i = 0; i < n; i++) {
      const hot = (a: number) => on && on[a] === i
      ctx.fillStyle = hot(0) ? pal.fg : pal.fg3; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(tick(k.ids[i]), L - 8, i * c + c / 2)
      ctx.save(); ctx.translate(L + i * c + c / 2, n * c + 6); ctx.rotate(-Math.PI / 2); ctx.fillStyle = hot(1) ? pal.fg : pal.fg3; ctx.fillText(tick(k.ids[i]), 0, 0); ctx.restore()
    }
    if (on) { ctx.strokeStyle = pal.market; ctx.lineWidth = 2; ctx.strokeRect(L + on[1] * c - 1, on[0] * c - 1, c, c) }
  }, [k, pal, ramp, on])
  const at = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] | null => { const b = e.currentTarget.getBoundingClientRect(), { L, c } = geo(size.w, size.h), j = Math.floor((e.clientX - b.left - L) / c), i = Math.floor((e.clientY - b.top) / c); return i >= 0 && j >= 0 && i < n && j < n ? [i, j] : null }
  const open = (p: [number, number]) => { if (p[0] === p[1]) return; save('params:compare', { ...load<object>('params:compare', {}), a1: k.ids[p[0]], a2: k.ids[p[1]], a3: 'none', a4: 'none', a5: 'none' }); location.hash = '#/m/compare' }
  const v = on ? k.m[on[0]][on[1]] : null
  return (
    <div>
      <p className="mb-3 flex min-h-[24px] flex-wrap items-center justify-between gap-x-5 gap-y-1 text-[14px]" aria-live="polite">
        {on && on[0] !== on[1] ? <span><b className="font-semibold">{name(k.ids[on[0]])} и {name(k.ids[on[1]])}</b><span className="text-fg-2">: {v === null ? 'мало общих дней' : `корреляция ${num(v)}`}</span></span> : <span className="text-fg-2">Наведите на клетку, нажмите, чтобы сравнить пару</span>}
        <span className="flex items-center gap-2 text-[13px] text-fg-3">−1<i className="h-2 w-28 rounded-full" style={{ background: 'linear-gradient(90deg,var(--v0),var(--v2),var(--v4),var(--v6),var(--v8))' }} />+1</span>
      </p>
      <div className="scrollx"><canvas ref={ref} role="img" aria-label={`Карта корреляций ${n} активов. ${k.facts.map((f) => f.join(' ')).join('. ')}`} className="block w-full min-w-[480px] cursor-pointer" style={{ aspectRatio: `${n * 22 + 60} / ${n * 22 + 58}` }} onMouseMove={(e) => { const p = at(e); setOn((o) => (p?.[0] === o?.[0] && p?.[1] === o?.[1] ? o : p)) }} onMouseLeave={() => setOn(null)} onClick={(e) => { const p = at(e); if (p) open(p) }} /></div>
    </div>
  )
}

type Key = 'id' | 'vol' | 'va' | 'worst' | 'dd' | 'ret' | 'beta'
const COLS: [Key, string][] = [['id', 'Актив'], ['ret', 'За год'], ['vol', 'Волатильность'], ['va', 'VaR 95 %, день'], ['worst', 'Худший день'], ['dd', 'От максимума'], ['beta', 'Бета к S&P 500']]
export function RiskTable({ k }: { k: Risk }) {
  const [s, setS] = useState<{ k: Key; d: 1 | -1 }>({ k: 'vol', d: -1 }), max = Math.max(...k.rows.map((r) => r.vol))
  const rows = useMemo(() => [...k.rows].sort((a, b) => { const x = s.k === 'id' ? name(a.id) : a[s.k] ?? -9, y = s.k === 'id' ? name(b.id) : b[s.k] ?? -9; return (x < y ? -1 : x > y ? 1 : 0) * s.d }), [k, s])
  return (
    <Panel title="Риск по активам" actions={<span className="text-[13px] text-fg-3">{fmtDate(k.from)} – {fmtDate(k.to)}</span>}>
      <div className="scrollx"><table className="mk num">
        <thead><tr>{COLS.map(([c, t]) => <th key={c} className={c === 'id' ? '' : 'r'} aria-sort={s.k === c ? (s.d === 1 ? 'ascending' : 'descending') : undefined}><button type="button" onClick={() => setS({ k: c, d: s.k === c ? (-s.d as 1 | -1) : c === 'id' ? 1 : -1 })}>{t}{s.k === c && <span aria-hidden> {s.d === 1 ? '↑' : '↓'}</span>}</button></th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} onClick={() => { setAsset(r.id); location.hash = '#/forecast' }}>
          <td><a href="#/forecast" onClick={() => setAsset(r.id)} className="font-semibold">{name(r.id)}</a> <span className="text-fg-3 max-sm:hidden">{tick(r.id)}</span></td>
          <td className={'r ' + (r.ret >= 0 ? 'text-good' : 'text-bad')}>{spc(r.ret, 0)}</td>
          <td className="r"><span className="inline-flex items-center gap-2.5"><span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-3 max-sm:hidden!"><span className="block h-full rounded-full bg-accent" style={{ width: (r.vol / max) * 100 + '%' }} /></span>{pc(r.vol, 0)}</span></td>
          <td className="r">{pc(r.va)}</td><td className="r">{pc(r.worst)}</td><td className="r">{pc(r.dd, 0)}</td><td className="r">{r.beta === null ? 'нет данных' : num(r.beta)}</td></tr>)}</tbody>
      </table></div>
      <p className="mt-4 text-[13px] leading-relaxed text-fg-3">Всё посчитано по дневным закрытиям за 252 последних торговых дня. VaR 95 %: в один день из двадцати падение было больше этого. Это прошлое, а не прогноз.</p>
    </Panel>
  )
}
