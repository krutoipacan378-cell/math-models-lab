import { useMemo, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { REGISTRY, assetById } from '../../lib/assets'
import { useSeries, srcLine, fmtDate, type Series } from '../../lib/marketData'
import { sma, ema, rsi as rsiF, idxOnOrBefore, shiftDate, periodsPerYear } from '../../lib/ta'
import { D } from '../../details/common'
import { Panel, StatsCard, CsvButton, Note, Segmented } from '../../components/ui'
import { buildStrategies, simulateW, hasDivs, dividendIncome, type SimResult } from '../../lib/strategies'
import { LineChartBox } from '../../components/charts'
import { CandleChart } from '../../components/CandleChart'
import { MetricInfo, ML } from '../../components/MetricInfo'
import { mean, std } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = { asset: string; strategy: string; side: string; years: number; fee: number; slip: number; capital: number; fast: number; slow: number; rsiLow: number; rsiHigh: number; volTarget: number }
type Trade = { inI: number; outI: number | null; inPx: number; outPx: number | null; ret: number | null }
type Result = { equity: number[]; trades: Trade[]; inPos: boolean[] }

/** Активы, по которым есть реальные цены. */
export const DATA_ASSETS = REGISTRY.filter((a) => a.yf || a.binance || a.id === 'ton')
export const assetOptions = () => DATA_ASSETS.map((a) => ({ value: a.id, label: `${a.ticker.split(' ')[0]} · ${a.name}` }))

/**
 * Симуляция «всё или ничего» без заглядывания в будущее: сигнал считается по закрытию дня i
 * (индикаторы используют только цены ≤ i) и исполняется по тому же закрытию с проскальзыванием.
 * Комиссия берётся с суммы каждой сделки (вход и выход). Свободные деньги лежат без процентов.
 */
export function simulate(c: number[], i0: number, want: (i: number, inPos: boolean) => boolean, fee: number, slip: number, capital: number, forceStart = false): Result {
  let cash = capital, units = 0
  const equity: number[] = [], trades: Trade[] = [], inPos: boolean[] = []
  for (let i = i0; i < c.length; i++) {
    const pos = units > 0
    const w = forceStart && i === i0 ? true : want(i, pos)
    if (w && !pos) {
      const px = c[i] * (1 + slip); units = (cash * (1 - fee)) / px; trades.push({ inI: i, outI: null, inPx: px, outPx: null, ret: null }); cash = 0
    } else if (!w && pos) {
      const px = c[i] * (1 - slip); cash = units * px * (1 - fee); units = 0
      const t = trades[trades.length - 1]; t.outI = i; t.outPx = px; t.ret = (px * (1 - fee)) / (t.inPx / (1 - fee)) - 1
    }
    equity.push(cash + units * c[i]); inPos.push(units > 0)
  }
  const t = trades[trades.length - 1]
  if (t && t.outI === null) t.ret = (c[c.length - 1] * (1 - fee)) / (t.inPx / (1 - fee)) - 1 // открытая позиция — по последней цене
  return { equity, trades, inPos }
}
export function stats(eq0: number[], ppy: number, capital: number, rf = 0) {
  const eq = [capital, ...eq0] // от стартового капитала: издержки первой покупки учитываются
  const r = eq.slice(1).map((v, i) => Math.log(v / eq[i]))
  let peak = eq[0], mdd = 0
  for (const v of eq) { peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1) }
  const years = r.length / ppy, total = eq[eq.length - 1] / eq[0] - 1, sd = std(r) * Math.sqrt(ppy)
  const arith = mean(r) * ppy + (std(r) ** 2 * ppy) / 2
  return { total, cagr: Math.pow(1 + total, 1 / years) - 1, sharpe: sd > 0 ? (arith - rf) / sd : NaN, mdd, vol: sd, years }
}

const STRATS = [
  { value: 'bh', label: 'Купить и держать' },
  { value: 'sma', label: 'Тренд: пересечение SMA' }, { value: 'ema200', label: 'Тренд: цена выше EMA200' }, { value: 'ema200f', label: 'Тренд: EMA200 с фильтром ±2%' }, { value: 'ema50200', label: 'Тренд: пересечение EMA 50/200' }, { value: 'macd', label: 'Тренд: MACD выше сигнальной' }, { value: 'donch', label: 'Тренд: пробой канала 55/20 (черепахи)' }, { value: 'mom', label: 'Тренд: моментум 12−1 мес.' },
  { value: 'trendvol', label: 'Риск: SMA200 + таргет волатильности' }, { value: 'voltgt', label: 'Риск: таргет волатильности' },
  { value: 'rsi', label: 'Возврат: RSI 30/70' }, { value: 'rsi2', label: 'Возврат: RSI(2) Коннорса' }, { value: 'boll', label: 'Возврат: отскок от полосы Боллинджера' },
  { value: 'divy', label: 'Дивиденды: доходность выше средней (акции)' },
]
const COLOR_LIST = ['var(--fg-3)', 'var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)', 'var(--accent)', 'var(--good)', '#14b8a6', '#c026d3', 'var(--fg-2)']
const colorOf = (k: string) => COLOR_LIST[Math.max(0, STRATS.findIndex((x) => x.value === k)) % COLOR_LIST.length]

function View({ params: p }: ViewProps<P>) {
  const a = assetById(p.asset) ?? assetById('spy')!
  const S = useSeries(a.id)
  if (S.loading) return <Panel><div className="py-8 text-center text-[13px] text-fg-3">Загрузка реальных цен…</div></Panel>
  if (!S.data) return <Panel title="Нет данных"><div className="py-4 text-[14px]"><b>{a.name}</b>: нет данных для бэктеста. {a.note ?? ''}</div></Panel>
  return <Run s={S.data} p={p} name={a.name} ticker={a.ticker.split(' ')[0]} />
}

function Run({ s, p, name, ticker }: { s: Series; p: P; name: string; ticker: string }) {
  const c = s.c, n = c.length
  const i0 = Math.max(0, idxOnOrBefore(s.t, shiftDate(s.t[n - 1], 0, 0, -p.years)))
  const ppy = periodsPerYear(s)
  const [view, setView] = useState<'sel' | 'all'>('sel')
  const R = useMemo(() => {
    const fee = p.fee / 100, slip = p.slip / 100
    const defs = buildStrategies(s, { fast: p.fast, slow: p.slow, rsiLow: p.rsiLow, rsiHigh: p.rsiHigh, volTarget: p.volTarget / 100, ls: p.side === 'ls' }, i0)
    const res: Record<string, SimResult> = {}
    for (const d of defs) res[d.key] = simulateW(c, i0, d.target, fee, slip, p.capital, d.band ?? 0.25)
    const raw = simulateW(c, i0, () => 1, 0, 0, p.capital) // buy&hold без издержек — для сверки
    return { defs, res, raw, fast: sma(c, p.fast), slow: sma(c, p.slow), rs: rsiF(c, 14), e50: ema(c, 50), e200: ema(c, 200) }
  }, [s, c, i0, p.fast, p.slow, p.fee, p.slip, p.capital, p.rsiLow, p.rsiHigh, p.volTarget, p.side])
  const st = useMemo(() => Object.fromEntries(Object.entries(R.res).map(([k, r]) => [k, stats(r.equity, ppy, p.capital)])) as Record<string, ReturnType<typeof stats>>, [R, ppy, p.capital])
  const key = R.res[p.strategy] ? p.strategy : 'sma'
  const def = R.defs.find((d) => d.key === key)!
  const cur = R.res[key], cs = st[key]
  const closed = cur.trades.filter((t) => t.ret !== null), wins = closed.filter((t) => t.ret! > 0).length
  const exposure = (k: string) => mean(R.res[k].w.map((x) => Math.abs(x)))
  const shortShare = cur.w.filter((x) => x < -0.01).length / cur.w.length
  const priceRet = c[n - 1] / c[i0] - 1, rawRet = R.raw.equity[R.raw.equity.length - 1] / p.capital - 1
  const step = Math.max(1, Math.floor((n - i0) / 700))
  const keys = view === 'all' ? R.defs.map((d) => d.key) : [...new Set(['bh', key])]
  const chart = useMemo(() => {
    const out: Record<string, number>[] = []
    const push = (k: number) => { const row: Record<string, number> = { k }; for (const d of R.defs) row[d.key] = R.res[d.key].equity[k]; out.push(row) }
    for (let k = 0; k < n - i0; k += step) push(k)
    if (out[out.length - 1].k !== n - i0 - 1) push(n - i0 - 1)
    return out
  }, [R, n, i0, step])
  const dd = useMemo(() => {
    const out: { k: number; s: number; b: number; w: number }[] = []; let ps = 0, pb = 0
    const es = cur.equity, eb = R.res.bh.equity
    for (let k = 0; k < es.length; k++) { ps = Math.max(ps, es[k]); pb = Math.max(pb, eb[k]); if (k % step === 0 || k === es.length - 1) out.push({ k, s: es[k] / ps - 1, b: eb[k] / pb - 1, w: cur.w[k] * 100 }) }
    return out
  }, [cur, R, step])
  const dt = (k: number) => fmtDate(s.t[i0 + Math.round(k)] ?? '')
  const sl: Series = useMemo(() => ({ ...s, t: s.t.slice(i0), o: s.o.slice(i0), h: s.h.slice(i0), l: s.l.slice(i0), c: s.c.slice(i0), v: s.v.slice(i0) }), [s, i0])
  const markers = cur.trades.slice(-150).flatMap((t) => [{ i: t.inI - i0, kind: (t.side > 0 ? 'golden' : 'death') as 'golden' | 'death', label: t.side > 0 ? 'лонг' : 'шорт' }])
  const overlays = key === 'sma' ? [{ name: `SMA${p.fast}`, data: R.fast.slice(i0), color: 'var(--s1)' }, { name: `SMA${p.slow}`, data: R.slow.slice(i0), color: 'var(--s3)', width: 1.8 }]
    : key === 'ema200' || key === 'ema200f' ? [{ name: 'EMA200', data: R.e200.slice(i0), color: 'var(--s3)', width: 1.8 }, ...(key === 'ema200f' ? [{ name: '+2%', data: R.e200.slice(i0).map((x) => x * 1.02), color: 'var(--fg-3)', width: 1 }, { name: '−2%', data: R.e200.slice(i0).map((x) => x * 0.98), color: 'var(--fg-3)', width: 1 }] : [])]
    : key === 'ema50200' ? [{ name: 'EMA50', data: R.e50.slice(i0), color: 'var(--s1)' }, { name: 'EMA200', data: R.e200.slice(i0), color: 'var(--s3)', width: 1.8 }] : []
  const vsBH = cs.total - st.bh.total
  const bestSharpe = Object.entries(st).sort((a, b) => (b[1].sharpe || -9) - (a[1].sharpe || -9))[0][0]
  // годовая доходность по календарным годам
  const yearly = useMemo(() => {
    const out: Record<string, number | string>[] = []
    let y0 = -1, a = 0
    const eqs = (k: string) => R.res[k].equity
    for (let k = 0; k <= n - i0; k++) {
      const y = k < n - i0 ? +s.t[i0 + k].slice(0, 4) : -1
      if (y !== y0) { if (y0 !== -1) { const row: Record<string, number | string> = { y: y0 }; for (const d of R.defs) { const e = eqs(d.key); row[d.key] = e[k - 1] / (a === 0 ? p.capital : e[a - 1]) - 1 } out.push(row) } y0 = y; a = k }
    }
    return out
  }, [R, n, i0, s.t, p.capital])
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-1 rounded-[6px] border border-line bg-surface px-5 py-3">
        <div><div className="eyebrow text-fg-3">{ticker} · {def.label}{p.side === 'ls' && def.ls ? ' · лонг/шорт' : ''}<MetricInfo k="btStrat" /></div><div className="font-display text-[28px] leading-none">{name}</div></div>
        <div className="num text-[12px] text-fg-2">{dt(0)} — {dt(n - i0 - 1)} · {n - i0} дн. · капитал ${p.capital.toLocaleString('ru-RU')}</div>
        <div className="num ml-auto text-[11px] text-good">● {srcLine(s)}</div>
      </div>
      <div className="text-[12px] text-fg-2">{def.note}{p.side === 'ls' && !def.ls && key !== 'bh' ? ' Режим «лонг/шорт» к этой стратегии не применяется: она только покупает.' : ''}</div>
      <StatsCard items={[
        { label: <ML k="cagr">CAGR</ML>, value: pct(cs.cagr, 1), tone: cs.cagr >= 0 ? 'good' : 'bad', hint: `итого ${pct(cs.total, 1)}` },
        { label: <ML k="sharpe">Sharpe</ML>, value: fmt(cs.sharpe, 2), tone: 'accent', hint: `B&H ${fmt(st.bh.sharpe, 2)}` },
        { label: <ML k="mdd">Max drawdown</ML>, value: pct(cs.mdd, 1), tone: 'bad', hint: `B&H ${pct(st.bh.mdd, 1)}` },
        { label: <ML k="vol">Волатильность</ML>, value: pct(cs.vol, 1), hint: `B&H ${pct(st.bh.vol, 1)}` },
        { label: <ML k="btTrades">Сделок</ML>, value: String(cur.trades.length), hint: cur.trades.some((t) => t.outI === null) ? 'последняя открыта' : 'все закрыты' },
        { label: <ML k="btWin">% прибыльных</ML>, value: closed.length ? pct(wins / closed.length, 0) : '—', hint: `${wins} из ${closed.length}` },
        { label: <ML k="btExposure">Время в рынке</ML>, value: pct(exposure(key), 0), hint: shortShare > 0 ? `в шорте ${pct(shortShare, 0)} времени` : 'средняя доля капитала' },
        { label: <ML k="btVsBH">vs Buy & hold</ML>, value: (vsBH >= 0 ? '+' : '') + (vsBH * 100).toFixed(1) + ' п.п.', tone: vsBH >= 0 ? 'good' : 'bad', hint: `B&H итого ${pct(st.bh.total, 1)}` },
      ]} />
      <Panel title={<span>Кривая капитала, $<MetricInfo k="btEquity" /></span>} actions={<div className="flex items-center gap-2"><Segmented value={view} onChange={setView} options={[{ value: 'sel', label: 'Выбранная vs B&H' }, { value: 'all', label: `Все ${R.defs.length}` }]} /><CsvButton rows={() => chart.map((x) => ({ date: s.t[i0 + x.k], ...x }))} /></div>}>
        <LineChartBox data={chart} x="k" height={320} logY xFmt={dt} refY={[{ v: p.capital, label: 'старт' }]}
          series={keys.map((k) => ({ key: k, name: R.defs.find((d) => d.key === k)!.label, color: colorOf(k), width: k === key ? 2.6 : 1.3, dash: k === 'bh' }))} />
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={<span>Просадки: стратегия vs buy & hold<MetricInfo k="dd" /></span>}>
          <LineChartBox data={dd} x="k" height={200} xFmt={dt} series={[{ key: 's', name: 'стратегия', color: colorOf(key), area: true, width: 1.5 }, { key: 'b', name: 'buy & hold', color: 'var(--fg-3)', width: 1.2, dash: true }]} />
        </Panel>
        <Panel title={<span>Позиция, % капитала (минус — шорт)<MetricInfo k="btPos" /></span>}>
          <LineChartBox data={dd} x="k" height={200} xFmt={dt} yDomain={[-100, 100]} series={[{ key: 'w', name: 'позиция, %', color: colorOf(key), area: true, width: 1.3, step: true }]} refY={[{ v: 0, label: '' }]} />
        </Panel>
      </div>
      <Panel title={<span>Сравнение всех стратегий · {ticker} · {dt(0)} — {dt(n - i0 - 1)}<MetricInfo k="btCompare" /></span>}>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] [&_td+td]:pl-3 [&_th+th]:pl-3 [&_td]:whitespace-nowrap">
            <thead><tr className="text-[10px] uppercase tracking-[0.1em] text-fg-3"><th className="py-1 text-left font-medium">Стратегия</th><th className="text-left font-medium">Тип</th><th className="text-right font-medium">Итого</th><th className="text-right font-medium">CAGR</th><th className="text-right font-medium">Sharpe</th><th className="text-right font-medium">Волат.</th><th className="text-right font-medium">Max DD</th><th className="text-right font-medium">Сделок</th><th className="text-right font-medium">В рынке</th></tr></thead>
            <tbody>{R.defs.map((d) => { const x = st[d.key]; return (
              <tr key={d.key} className={'border-t border-line ' + (d.key === key ? 'bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] font-semibold' : '')}><td className="py-1.5"><span style={{ color: colorOf(d.key) }}>■</span> {d.label}{d.key === bestSharpe && <span className="ml-1.5 rounded bg-good/20 px-1 text-[9.5px] text-good">лучший Sharpe</span>}</td>
                <td className="text-fg-3">{d.group}{p.side === 'ls' && d.ls ? ' · L/S' : ''}</td>
                <td className={'num text-right ' + (x.total >= 0 ? 'text-good' : 'text-bad')}>{pct(x.total, 1)}</td><td className="num text-right">{pct(x.cagr, 1)}</td>
                <td className="num text-right">{fmt(x.sharpe, 2)}</td><td className="num text-right">{pct(x.vol, 0)}</td><td className="num text-right text-bad">{pct(x.mdd, 1)}</td><td className="num text-right">{R.res[d.key].trades.length}</td><td className="num text-right">{pct(exposure(d.key), 0)}</td></tr>) })}</tbody>
          </table>
        </div>
        <div className="mt-3 rounded-[4px] border border-line bg-surface-2 px-3 py-2 text-[11.5px] text-fg-2" data-testid="bh-check">
          Сверка: изменение цены {ticker} за период <b className="num">{pct(priceRet, 2)}</b> = buy & hold без издержек <b className="num">{pct(rawRet, 2)}</b>; с комиссией {p.fee}% и проскальзыванием {p.slip}% — <b className="num">{pct(st.bh.total, 2)}</b>.
        </div>
      </Panel>
      <Panel title={<span>Доходность по календарным годам<MetricInfo k="btYears" /></span>}>
        <div className="overflow-x-auto">
          <table className="num w-full text-[11.5px] [&_td]:whitespace-nowrap">
            <thead><tr className="text-[10px] text-fg-3"><th className="py-1 pr-3 text-left font-medium">Стратегия</th>{yearly.map((r) => <th key={r.y} className="px-1 text-right font-medium">{r.y}</th>)}</tr></thead>
            <tbody>{R.defs.map((d) => <tr key={d.key} className={'border-t border-line ' + (d.key === key ? 'font-semibold' : '')}><td className="py-1 pr-3 font-sans">{d.label}</td>{yearly.map((r) => { const v = r[d.key] as number; return <td key={r.y} className="px-1 text-right" style={{ background: `color-mix(in srgb, ${v >= 0 ? 'var(--good)' : 'var(--bad)'} ${Math.min(45, Math.abs(v) * 120).toFixed(0)}%, transparent)` }}>{(v * 100).toFixed(0)}</td> })}</tr>)}</tbody>
          </table>
        </div>
        <div className="mt-1 text-[11px] text-fg-3">%, первый и последний год — неполные.</div>
      </Panel>
      {hasDivs(s) && <DividendBlock s={s} i0={i0} capital={p.capital} ticker={ticker} />}
      <Panel title="Сделки на графике цены (▲ вход в лонг · ▼ вход в шорт)">
        <CandleChart s={sl} overlays={overlays} markers={markers} range={99999} style="line" logY rsi={key === 'rsi' || key === 'rsi2' ? R.rs.slice(i0) : null} height={key.startsWith('rsi') ? 420 : 340} />
        <Src s={s} />
      </Panel>
      <Panel title={`Последние сделки (${Math.min(15, cur.trades.length)} из ${cur.trades.length})`}>
        {cur.trades.length ? (
          <table className="w-full text-[12px]"><thead><tr className="text-[10px] uppercase tracking-[0.1em] text-fg-3"><th className="py-1 text-left font-medium">Сторона</th><th className="text-left font-medium">Вход</th><th className="text-right font-medium">Цена входа</th><th className="text-left pl-4 font-medium">Выход</th><th className="text-right font-medium">Цена выхода</th><th className="text-right font-medium">Результат</th></tr></thead>
            <tbody>{cur.trades.slice(-15).reverse().map((t, i) => (
              <tr key={i} className="num border-t border-line"><td className={'py-1 ' + (t.side > 0 ? 'text-good' : 'text-bad')}>{t.side > 0 ? 'лонг' : 'шорт'}</td><td>{fmtDate(s.t[t.inI])}</td><td className="text-right">{fmt(t.inPx, 2)}</td><td className="pl-4">{t.outI !== null ? fmtDate(s.t[t.outI]) : <span className="text-fg-3">открыта</span>}</td><td className="text-right">{t.outPx !== null ? fmt(t.outPx, 2) : '—'}</td>
                <td className={'text-right ' + (t.ret! >= 0 ? 'text-good' : 'text-bad')}>{pct(t.ret!, 1)}</td></tr>
            ))}</tbody></table>
        ) : <Note>За период стратегия не открыла ни одной сделки.</Note>}
        <div className="mt-2 text-[10.5px] text-fg-3">Шорт: доход при падении цены; стоимость займа бумаг и проценты на свободные деньги не учитываются. Прошлые результаты не гарантируют будущих. Не является инвестиционной рекомендацией.</div>
      </Panel>
    </>
  )
}

/** Дивиденды: реинвестировать или забирать деньгами. */
function DividendBlock({ s, i0, capital, ticker }: { s: Series; i0: number; capital: number; ticker: string }) {
  const D = useMemo(() => dividendIncome(s, i0, capital), [s, i0, capital])
  const n = D.drip.length, step = Math.max(1, Math.floor(n / 600))
  const data = useMemo(() => { const o: { k: number; drip: number; cash: number }[] = []; for (let k = 0; k < n; k += step) o.push({ k, drip: D.drip[k], cash: D.cash[k] }); o.push({ k: n - 1, drip: D.drip[n - 1], cash: D.cash[n - 1] }); return o }, [D, n, step])
  const dt = (k: number) => fmtDate(s.t[i0 + Math.round(k)] ?? '')
  const totalCash = D.income.reduce((a, x) => a + x.cash, 0)
  return (
    <Panel title={<span>Дивиденды {ticker}: реинвестировать или получать деньгами<MetricInfo k="drip" /></span>}>
      <StatsCard cols={4} items={[
        { label: <ML k="drip">С реинвестированием</ML>, value: '$' + Math.round(D.drip[n - 1]).toLocaleString('ru-RU'), tone: 'good', hint: `итого ${pct(D.drip[n - 1] / capital - 1, 1)}` },
        { label: <ML k="drip">Дивиденды деньгами</ML>, value: '$' + Math.round(D.cash[n - 1]).toLocaleString('ru-RU'), hint: `из них выплаты $${Math.round(totalCash).toLocaleString('ru-RU')}` },
        { label: <ML k="yoc">Доходность на вложенное</ML>, value: pct(D.yoc, 2), hint: 'дивиденды за 12 мес. / стартовый капитал' },
        { label: <ML k="drip">Выигрыш реинвестирования</ML>, value: '$' + Math.round(D.drip[n - 1] - D.cash[n - 1]).toLocaleString('ru-RU'), hint: 'сложный процент' },
      ]} />
      <div className="mt-3 grid gap-4 xl:grid-cols-2">
        <LineChartBox data={data} x="k" height={220} xFmt={dt} series={[{ key: 'drip', name: 'реинвестирование', color: 'var(--good)', width: 2 }, { key: 'cash', name: 'выплаты деньгами (цена + накопленные выплаты)', color: 'var(--s1)', width: 1.6 }]} refY={[{ v: capital, label: 'старт' }]} />
        <LineChartBox data={D.income} x="y" height={220} xFmt={(v) => String(Math.round(v))} series={[{ key: 'cash', name: 'доход в год, $ (без реинвестирования)', color: 'var(--s1)', dot: true }, { key: 'drip', name: 'доход в год, $ (с реинвестированием)', color: 'var(--good)', dot: true }]} />
      </div>
      <div className="mt-2 text-[11px] text-fg-3">Цена без дивидендной корректировки восстановлена из скорректированной цены Yahoo и выплат. Налоги на дивиденды не учитываются.</div>
    </Panel>
  )
}
const Src = ({ s }: { s: Series }) => <div className="num mt-2 text-[10.5px] text-fg-3">Источник: {srcLine(s)}</div>

export const model = defineModel<P>({
  id: 'backtest',
  name: 'Бэктест стратегий',
  category: 'terminal',
  type: 'stochastic',
  View,
  order: 4,
  summary: '14 стратегий на реальных ценах (Yahoo Finance / Binance) с комиссией и проскальзыванием: тренд (SMA, EMA200, EMA 50/200, MACD, черепахи, моментум), риск (таргет волатильности), возврат к среднему (RSI, RSI(2), Боллинджер), дивидендная; режим лонг/шорт. Кривая капитала, таблица всех стратегий, доходность по годам, дивиденды с реинвестированием и без.',
  paramsSchema: [
    { key: 'asset', label: 'Актив', kind: 'select', default: 'spy', options: assetOptions(),
      details: D('На каком активе проверять стратегию. Берутся реальные дневные цены закрытия (акции — скорректированные на сплиты и дивиденды).', 'Не число.', 'Не число.', 'Индексы (SPY, QQQ) — классика бэктестов; крипта — высокая волатильность и много сигналов.', 'SPY за 10 лет — эталон «купить и держать».') },
    { key: 'strategy', label: 'Стратегия', kind: 'select', default: 'sma', options: STRATS,
      details: D('Правило входа и выхода. 14 стратегий в 4 группах. Тренд: пересечение SMA, цена выше EMA200, EMA200 с фильтром ±2%, пересечение EMA 50/200, MACD, пробой канала «черепах», моментум 12−1. Риск: тренд с таргетом волатильности и чистый таргет волатильности (размер позиции уменьшается в нервные периоды). Возврат к среднему: RSI 30/70, RSI(2) Коннорса, отскок от полосы Боллинджера. Дивиденды (только акции с выплатами): держать, когда дивидендная доходность выше своей 5-летней медианы.', 'Не число.', 'Не число.', 'Сравнивайте любую стратегию с buy & hold. Таблица ниже графика считает все стратегии сразу на одних и тех же ценах и издержках.', 'Трендовые стратегии обычно снижают просадки в долгих медвежьих рынках (2022), но отстают в быстрых отскоках. Стратегии возврата к среднему хорошо работают на индексах и плохо — на акциях в сильном тренде.') },
    { key: 'side', label: 'Направление', kind: 'select', default: 'long', options: [{ value: 'long', label: 'Только лонг (покупка)' }, { value: 'ls', label: 'Лонг/шорт (шорт вместо денег)' }],
      details: D('Что делать, когда трендовая стратегия выходит из рынка. «Только лонг» — держать деньги. «Лонг/шорт» — открывать короткую позицию (зарабатывать на падении). Применяется к трендовым стратегиям: SMA, EMA200, EMA 50/200, MACD, черепахи, моментум.', 'Не число.', 'Не число.', 'Лонг/шорт выигрывает в долгих падениях и сильно проигрывает в растущем рынке с частыми ложными сигналами.', 'SPY за 10 лет: шорт в коррекциях часто съедает больше, чем приносит, — рынок растёт большую часть времени.') },
    { key: 'years', label: 'Период, лет', kind: 'number', min: 1, max: 10, step: 1, default: 10,
      details: D('Сколько последних лет истории тестировать. Индикаторы считаются по всей доступной истории, поэтому с первого дня периода они уже «прогреты».', 'Больше рыночных режимов (кризисы, бычьи рынки) — выводы надёжнее.', 'Результат сильнее зависит от одного удачного или неудачного года.', '5–10 лет; меньше 3 — статистически слабо.', '10 лет SPY ≈ 2 500 торговых дней и включает 2020 и 2022.', 'T = \\hl{Y}') },
    { key: 'fee', label: 'Комиссия, %', kind: 'number', min: 0, max: 1, step: 0.01, default: 0.05,
      details: D('Комиссия брокера или биржи в процентах от суммы каждой сделки — берётся и при покупке, и при продаже.', 'Частые сделки теряют всё больше: RSI-стратегия страдает сильнее трендовой.', 'Ближе к идеальному миру без издержек.', '0–0,05% у брокеров США, 0,1% на Binance спот, до 0,3% у части российских брокеров.', 'При 0,1% и 20 сделках в год теряется ≈ 4% в год только на комиссиях.', 'V \\leftarrow V\\,(1 - \\hl{f})') },
    { key: 'slip', label: 'Проскальзывание, %', kind: 'number', min: 0, max: 1, step: 0.01, default: 0.05,
      details: D('Насколько реальная цена исполнения хуже цены сигнала (закрытия): спред и движение цены при входе.', 'Стратегия исполняется хуже — проверка на устойчивость.', 'Ближе к идеальному исполнению.', 'Ликвидные акции и индексы 0,02–0,05%; альткоины 0,1–0,5%.', 'Покупка по сигналу при цене 100 и проскальзывании 0,1% → фактически по 100,10.', 'P_{\\text{исп}} = P_{\\text{close}}(1 \\pm \\hl{s})') },
    { key: 'capital', label: 'Начальный капитал, $', kind: 'number', min: 1000, max: 1000000, step: 1000, default: 10000,
      details: D('Стартовая сумма на счёте. На проценты не влияет — только масштаб кривой капитала.', 'Масштаб графика больше.', 'Масштаб меньше.', 'Любое значение.', '$10 000 → итоговая сумма сразу читается как «во сколько раз выросли деньги».') },
    { key: 'fast', label: 'Быстрая SMA, дней', kind: 'number', min: 5, max: 100, step: 1, default: 50, showIf: (q) => q.strategy === 'sma',
      details: D('Период быстрой скользящей средней в стратегии пересечения.', 'Меньше сигналов, позже вход и выход.', 'Больше сигналов и ложных пересечений, выше издержки.', '20–50.', 'Классика — 50/200 («золотой крест»).', 'SMA_{\\hl{n}} > SMA_{m}') },
    { key: 'slow', label: 'Медленная SMA, дней', kind: 'number', min: 50, max: 300, step: 5, default: 200, showIf: (q) => q.strategy === 'sma',
      details: D('Период медленной средней — «долгосрочный тренд».', 'Стратегия реже меняет позицию, дольше держит.', 'Быстрее реагирует, но чаще ошибается.', '100–200.', 'SMA200 — самый популярный фильтр долгосрочного тренда у фондов.', 'SMA_{n} > SMA_{\\hl{m}}') },
    { key: 'volTarget', label: 'Целевая волатильность, %', kind: 'number', min: 5, max: 60, step: 1, default: 15, showIf: (q) => q.strategy === 'trendvol' || q.strategy === 'voltgt',
      details: D('Какую годовую волатильность держит стратегия: доля капитала в активе = цель / фактическая волатильность за 20 дней (не больше 100%).', 'Позиция крупнее — ближе к buy & hold, выше риск.', 'Позиция меньше, просадки мельче, доходность ниже.', '10–20% для акций и индексов, 30–50% для крипты.', 'Волатильность SPY 30% (кризис) при цели 15% → в рынке 50% капитала; при 12% → 100%.', 'w_t = \\min\\left(1, \\frac{\\hl{\\sigma^*}}{\\sigma_{20}}\\right)') },
    { key: 'rsiLow', label: 'RSI: покупать ниже', kind: 'number', min: 10, max: 50, step: 1, default: 30, showIf: (q) => q.strategy === 'rsi',
      details: D('Порог перепроданности: стратегия покупает, когда RSI(14) опускается ниже этого уровня.', 'Покупки чаще, но и «ловля падающих ножей» тоже.', 'Покупки реже — только на сильных распродажах.', '20–35.', 'Классика: 30. На крипте часто используют 25.', 'RSI_t < \\hl{L}') },
    { key: 'rsiHigh', label: 'RSI: продавать выше', kind: 'number', min: 50, max: 90, step: 1, default: 70, showIf: (q) => q.strategy === 'rsi',
      details: D('Порог перекупленности: позиция закрывается, когда RSI(14) поднимается выше этого уровня.', 'Держит позицию дольше, ловит больший рост, но может отдать прибыль.', 'Фиксирует прибыль раньше.', '65–80.', 'Классика: 70. В сильном тренде RSI может долго держаться выше 70.', 'RSI_t > \\hl{H}') },
  ],
  presets: [
    { name: 'SPY · тренд + таргет волатильности', params: { asset: 'spy', strategy: 'trendvol', years: 10, volTarget: 15 }, note: 'Классика риск-менеджмента фондов: SMA200 и размер позиции по волатильности' },
    { name: 'BTC · черепахи лонг/шорт', params: { asset: 'btc', strategy: 'donch', side: 'ls', years: 8, fee: 0.1, slip: 0.05 }, note: 'Пробой канала 55/20 с шортом на биткоине' },
    { name: 'KO · дивидендная', params: { asset: 'ko', strategy: 'divy', years: 10 }, note: 'Покупать Coca-Cola, когда дивидендная доходность выше средней' },
    { name: 'QQQ · RSI(2) Коннорса', params: { asset: 'qqq', strategy: 'rsi2', years: 10 }, note: 'Покупка коротких просадок в восходящем тренде' },
    { name: 'BRK · цена выше EMA200', params: { asset: 'brk', strategy: 'ema200', years: 10 }, note: 'Держать Berkshire только выше 200-дневной экспоненциальной средней' },
    { name: 'BTC · EMA200 с фильтром ±2%', params: { asset: 'btc', strategy: 'ema200f', years: 8, fee: 0.1, slip: 0.05 }, note: 'Тренд по EMA200 с буфером против ложных пробоев' },
    { name: 'SPY · SMA 50/200', params: { asset: 'spy', strategy: 'sma', years: 10 }, note: 'Трендовый фильтр на индексе S&P 500' },
    { name: 'BTC · RSI 30/70', params: { asset: 'btc', strategy: 'rsi', years: 8, fee: 0.1, slip: 0.05 }, note: 'Контртрендовая стратегия на биткоине, комиссия Binance' },
    { name: 'NVDA · Buy & hold', params: { asset: 'nvda', strategy: 'bh', years: 10 }, note: 'Проверка: равно реальной доходности акции за период' },
  ],
  explanation: {
    what: 'Бэктест — проверка правила торговли на исторических ценах. Здесь используются реальные дневные цены закрытия из Yahoo Finance (акции, индексы, сырьё) или Binance (крипта). Сигнал считается по закрытию дня и исполняется по той же цене с проскальзыванием — без заглядывания в будущее. С каждой сделки берётся комиссия.',
    formulas: [
      { tex: 'V_{t} = \\text{деньги}_t + \\text{кол-во}_t \\cdot P_t', caption: 'Стоимость счёта' },
      { tex: 'CAGR = (V_T / V_0)^{1/T} - 1,\\quad \\text{Sharpe} = \\frac{\\bar r - r_f}{\\sigma}' },
      { tex: 'MDD = \\min_t \\left(\\frac{V_t}{\\max_{s\\le t}V_s} - 1\\right)' },
    ],
    watch: 'Сравните SMA 50/200 с buy & hold на SPY: доходность обычно ниже, но просадки 2020 и 2022 мельче. Увеличьте комиссию до 0,3% на RSI-стратегии — выигрыш быстро тает. Сверка внизу таблицы показывает, что buy & hold без издержек в точности равен изменению цены актива.',
    applications: 'Проверка торговых идей до запуска, оценка влияния издержек, обучение — почему «простые правила» редко стабильно обгоняют рынок.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.lineWidth = 1.5
    let y1 = h * 0.75, y2 = h * 0.75
    const p1: number[][] = [], p2: number[][] = []
    for (let x = 0; x <= w; x += 4) { const z = Math.sin(x * 0.07) + Math.sin(x * 0.023) * 1.6; y1 -= 0.35 + z * 0.9; y2 -= 0.3 + Math.max(0, z) * 0.9; p1.push([x, y1]); p2.push([x, y2]) }
    for (const [pts, c] of [[p1, fg], [p2, color]] as const) { ctx.strokeStyle = c; ctx.beginPath(); pts.forEach(([x, yy], i) => (i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy))); ctx.stroke() }
  },
})
