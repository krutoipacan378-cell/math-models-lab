/**
 * «Мини-Aladdin» — управление портфелем на реальных данных: позиции и P&L, распределение, вклад в риск,
 * сигналы-факты, сравнение методов построения портфеля (walk-forward), граница эффективности,
 * калькулятор ребалансировки, корреляции, стресс-тесты, прогноз, дивидендный доход и новости по позициям.
 * Только факты и расчёты. Не является инвестиционной рекомендацией.
 */
import { useMemo, useState, type CSSProperties } from 'react'
import { defineModel, type ViewProps } from '../types'
import { assetById, GROUP_LABEL } from '../../lib/assets'
import { useSeriesMany, useFundamentals, fmtDate, type Series, type Fundamentals } from '../../lib/marketData'
import { sma, rsi as rsiF, idxOnOrBefore, shiftDate } from '../../lib/ta'
import { Lazy } from '../../components/Lazy'
import { align, covMatrix, riskContrib, pVar, METHODS, weightsFor, backtest, curveStats, yieldsAligned, randomPortfolios, type Aligned } from '../../lib/portfolio'
import { divStats, rawPrices, hasDivs } from '../../lib/strategies'
import { REAL_STRESS } from './portfolioReal'
import { DATA_ASSETS } from './backtest.model'
import { useNews, timeAgo } from '../../lib/news'
import { D } from '../../details/common'
import { Panel, Segmented, NumInput, Note, inputCls, CsvButton } from '../../components/ui'
import { LineChartBox, ScatterBox } from '../../components/charts'
import { MetricInfo, ML } from '../../components/MetricInfo'
import { Bar, Cap, CorrTable, H, serie, Sq, Stats, Th, Wait } from './parts'
import { quantile, mean } from '../../lib/stats'
import { makeRng } from '../../lib/rng'
import { fmt, pct } from '../../lib/format'
import { Shocks, WhatIf } from './aladdinWhatIf'

type P = { holdings: string; years: number; rf: number; cap: number; fee: number; target: string; cash: number; horizon: number }
type Pos = { id: string; amount: number; cost: number | null }

const usd = (v: number, d = 0) => (!Number.isFinite(v) ? '—' : (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: d }))
const sgn = (v: number, d = 1) => (!Number.isFinite(v) ? '—' : (v >= 0 ? '+' : '') + (v * 100).toFixed(d) + '%')
const tone = (v: number) => (!Number.isFinite(v) ? '' : v >= 0 ? 'text-good' : 'text-bad')
const tk = (id: string) => assetById(id)?.ticker.split(' ')[0] ?? id.toUpperCase()

export function parseHoldings(txt: string): Pos[] {
  const out: Pos[] = []
  for (const line of txt.split(/[\n;,]+/)) {
    const [a, b, c] = line.trim().split(/\s+/)
    if (!a) continue
    const q = a.toLowerCase(), asset = DATA_ASSETS.find((x) => x.id === q || x.ticker.split(' ')[0].toLowerCase() === q)
    const amount = parseFloat((b ?? '').replace(/[$_]/g, ''))
    if (asset && amount > 0 && !out.some((x) => x.id === asset.id)) out.push({ id: asset.id, amount, cost: c ? parseFloat(c) || null : null })
  }
  return out
}
const serialize = (ps: Pos[]) => ps.map((x) => `${x.id} ${Math.round(x.amount)}${x.cost ? ' ' + x.cost : ''}`).join('\n')

function View({ params: p, setParam }: ViewProps<P>) {
  const pos = useMemo(() => parseHoldings(p.holdings), [p.holdings])
  const ids = useMemo(() => [...new Set([...pos.map((x) => x.id), 'spy', 'ust'])], [pos])
  const M = useSeriesMany(ids)
  const F = useFundamentals()
  return (
    <div className="tm al">
      {/* в разметке таблица ввода первая (не пересоздаётся при загрузке), на экране первой стоит сводка: order в terminal.css */}
      <Editor pos={pos} onChange={(ps) => setParam('holdings', serialize(ps))} />
      {pos.length < 2 ? <Wait>Добавьте хотя бы 2 позиции.</Wait>
        : M.loading || !M.data ? <Wait>Загрузка реальных цен {ids.length} активов…</Wait>
          : pos.filter((x) => M.data![x.id]).length < 2 ? <Wait>Нет цен минимум по 2 позициям: {pos.filter((x) => !M.data![x.id]).map((x) => tk(x.id)).join(', ')}</Wait>
          : <Book pos={pos.filter((x) => M.data![x.id])} data={M.data as Record<string, Series>} f={F.data ?? {}} p={p} missing={pos.filter((x) => !M.data![x.id]).map((x) => x.id)} setParam={setParam} />}
    </div>
  )
}

/* ---------------- редактор позиций ---------------- */
function Editor({ pos, onChange }: { pos: Pos[]; onChange: (p: Pos[]) => void }) {
  const [add, setAdd] = useState('aapl')
  const upd = (i: number, patch: Partial<Pos>) => onChange(pos.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const free = DATA_ASSETS.filter((a) => !pos.some((x) => x.id === a.id)), pick = free.some((a) => a.id === add) ? add : free[0]?.id // выбранный мог уже попасть в портфель
  return (
    <Panel title={<Cap k="alHoldings">Позиции портфеля</Cap>} actions={<>
      <select className={inputCls + ' !w-auto max-w-[200px]'} value={pick} onChange={(e) => setAdd(e.target.value)} aria-label="Актив для добавления">
        {free.map((a) => <option key={a.id} value={a.id}>{a.ticker.split(' ')[0]} · {a.name}</option>)}
      </select>
      <button type="button" className="btn" disabled={!pick} onClick={() => { if (pick) onChange([...pos, { id: pick, amount: 10000, cost: null }]) }}>Добавить позицию $10 000</button>
    </>}>
      <div className="tm-scroll">
        <table className="tt is-edit">
          <thead><tr><Th>Актив</Th><Th r>Сумма позиции, $</Th><Th r>Цена покупки (необяз.)</Th><Th /></tr></thead>
          <tbody>{pos.map((x, i) => (
            <tr key={x.id}>
              <td><Sq c={serie(i)} /><span className="name">{tk(x.id)}</span><span>{assetById(x.id)?.name}</span></td>
              <td><div className="ml-auto w-32"><NumInput value={x.amount} min={0} step={100} className="text-right" onChange={(v) => upd(i, { amount: v })} /></div></td>
              <td><div className="ml-auto w-28"><NumInput value={x.cost ?? 0} min={0} step="any" className="text-right" onChange={(v) => upd(i, { cost: v > 0 ? v : null })} /></div></td>
              <td className="r"><button type="button" className="tm-x" onClick={() => onChange(pos.filter((_, k) => k !== i))} title="Убрать" aria-label={'Убрать ' + tk(x.id)}>✕</button></td>
            </tr>))}</tbody>
        </table>
      </div>
      <p className="tm-note">Сумма — текущая стоимость позиции. Цена покупки — средняя цена за 1 бумагу или монету, для расчёта P&L. Всё хранится только в вашем браузере.</p>
    </Panel>
  )
}

/* ---------------- основной расчёт ---------------- */
function Book({ pos, data, f, p, missing, setParam }: { pos: Pos[]; data: Record<string, Series>; f: Record<string, Fundamentals>; p: P; missing: string[]; setParam: ViewProps<P>['setParam'] }) {
  const ids = pos.map((x) => x.id), nav = pos.reduce((a, x) => a + x.amount, 0)
  const W = pos.map((x) => x.amount / nav)
  const cal = data.spy
  const calc = useMemo(() => {
    const all = align([...ids, 'spy', 'ust'].filter((x, i, a) => a.indexOf(x) === i), data, cal, p.years)
    const pick = (list: string[]): Aligned => { const idx = list.map((id) => all.ids.indexOf(id)); return { ids: list, dates: all.dates, px: idx.map((i) => all.px[i]), R: idx.map((i) => all.R[i]) } }
    const A = pick(ids), B = pick(['spy', 'ust'])
    const T = A.R[0].length
    const { C, mu } = covMatrix(A.R)
    const lastYear = Math.max(0, T - 252)
    const C1 = covMatrix(A.R, lastYear, T).C
    const port = Array.from({ length: T }, (_, k) => W.reduce((a, w, i) => a + w * A.R[i][k], 0))
    const spyR = B.R[0]
    const beta = (() => { const mp = mean(port), ms = mean(spyR); let c = 0, v = 0; for (let k = 0; k < T; k++) { c += (port[k] - mp) * (spyR[k] - ms); v += (spyR[k] - ms) ** 2 } return c / v })()
    const sorted = port.slice().sort((a, b) => a - b), var95 = -quantile(sorted, 0.05, true), var99 = -quantile(sorted, 0.01, true)
    const es95 = -mean(sorted.slice(0, Math.max(1, Math.floor(T * 0.05))))
    const vol = Math.sqrt(pVar(C, W)), rc = riskContrib(C, W)
    const corr = C.map((r, i) => r.map((v, j) => v / Math.sqrt(C[i][i] * C[j][j])))
    // методы: walk-forward
    const yields = yieldsAligned(ids, data, A.dates)
    const startAt = Math.min(252, Math.floor(T / 3)), fee = p.fee / 100, cap = p.cap / 100
    const res = METHODS.map((m) => ({ m, bt: backtest(m.key, A, W, p.rf, cap, fee, yields, 252, startAt) })).filter((x) => x.bt.curve.length && (x.m.key !== 'div' || yields.some(Boolean)))
    const spyBt = backtest('cur', B, [1, 0], p.rf, 1, fee, [null, null], 252, startAt), b6040 = backtest('cur', B, [0.6, 0.4], p.rf, 1, fee, [null, null], 252, startAt)
    const targets = METHODS.map((m) => ({ key: m.key, w: weightsFor(m.key, A, lastYear, T, W, p.rf, cap, yields) }))
    return { A, T, C, C1, mu, port, beta, var95, var99, es95, vol, rc, corr, res, spyBt, b6040, startAt, targets, yields }
  }, [ids.join(','), W.join(','), data, cal, p.years, p.rf, p.cap, p.fee]) // eslint-disable-line react-hooks/exhaustive-deps

  const A = calc.A, L = A.dates.length - 1
  // по позициям
  const rows = pos.map((x, i) => {
    const s = data[x.id], n = s.c.length, px = s.c[n - 1]
    const at = (d: string) => s.c[Math.max(0, idxOnOrBefore(s.t, d))]
    const r1d = px / s.c[n - 2] - 1, r1m = px / at(shiftDate(s.last, 0, -1, 0)) - 1, rytd = px / at(`${+s.last.slice(0, 4) - 1}-12-31`) - 1, r1y = px / at(shiftDate(s.last, 0, 0, -1)) - 1
    const s200 = sma(s.c, 200)[n - 1], rsi = rsiF(s.c, 14)[n - 1], hi = Math.max(...s.h.slice(-252))
    const units = x.amount / px, pnl = x.cost ? units * (px - x.cost) : NaN
    const dv = hasDivs(s) ? divStats(s) : null, inc = dv ? units * dv.ttm : 0
    const fd = f[x.id], earn = fd?.earningsDate ? Math.ceil((+new Date(fd.earningsDate + 'T13:30:00Z') - Date.now()) / 86400000) : NaN
    return { ...x, i, s, px, units, r1d, r1m, rytd, r1y, s200, rsi, fromHi: px / hi - 1, pnl, dv, inc, w: W[i], rc: calc.rc[i], vol: Math.sqrt(calc.C[i][i]), earn, sector: fd?.sector ?? GROUP_LABEL[assetById(x.id)!.group] }
  })
  const day$ = rows.reduce((a, r) => a + r.amount * (1 - 1 / (1 + r.r1d)), 0)
  const ytd$ = rows.reduce((a, r) => a + r.amount * (1 - 1 / (1 + r.rytd)), 0)
  const pnl = rows.filter((r) => Number.isFinite(r.pnl)), pnl$ = pnl.reduce((a, r) => a + r.pnl, 0)
  const income = rows.reduce((a, r) => a + r.inc, 0)
  const curSt = curveStats(calc.res.find((x) => x.m.key === 'cur')!.bt.curve, p.rf)

  return (
    <>
      {missing.length > 0 && <Note tone="warn">Нет данных по: {missing.map(tk).join(', ')} — эти позиции не учитываются.</Note>}
      {/* сводка */}
      <section className="card tm-head">
        <div className="tm-head-row">
          <div>
            <div className="tm-kick">Стоимость портфеля<MetricInfo k="alNav" /></div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2"><span className="tm-price">{usd(nav)}</span><span className={'pill ' + (day$ >= 0 ? 'is-good' : 'is-bad')}>{usd(day$)} ({sgn(day$ / (nav - day$), 2)})</span><span className="text-[14px] text-fg-2">за день</span></div>
          </div>
          <dl className="tm-kpis">
            <div><dt>С начала года</dt><dd className={tone(ytd$)}>{usd(ytd$)}</dd></div>
            {pnl.length > 0 && <div><dt>P&L по цене покупки<MetricInfo k="alPnl" /></dt><dd className={tone(pnl$)}>{usd(pnl$)}<small>{pnl.length} из {rows.length} позиций</small></dd></div>}
            <div><dt>Дивиденды в год<MetricInfo k="alInc" /></dt><dd>{usd(income)}<small>доходность {pct(income / nav, 2)}</small></dd></div>
          </dl>
        </div>
        <div className="tm-strip" role="img" aria-label={'Доли: ' + rows.map((r) => `${tk(r.id)} ${pct(r.w, 0)}`).join(', ')}>{rows.map((r) => <span key={r.id} style={{ flexGrow: r.w * 100, '--c': serie(r.i) } as CSSProperties} />)}</div>
        <div className="tm-keys">{rows.map((r) => <span key={r.id}><Sq c={serie(r.i)} />{tk(r.id)}<b>{pct(r.w, 0)}</b></span>)}</div>
        <p className="tm-src mt-4">Данные на {fmtDate(A.dates[L])}, {A.dates.length} общих торговых дней с {fmtDate(A.dates[0])}</p>
      </section>
      <Stats items={[
        { label: <ML k="vol">Волатильность</ML>, value: pct(calc.vol, 1), hint: 'годовая, по ковариации' },
        { label: <ML k="beta">Бета к SPY</ML>, value: fmt(calc.beta, 2), hint: `рынок −10% → портфель ≈ ${sgn(-0.1 * calc.beta, 0)}` },
        { label: <ML k="var">VaR 1 день 95 / 99</ML>, value: `${usd(calc.var95 * nav)} / ${usd(calc.var99 * nav)}`, tone: 'bad', hint: 'исторический' },
        { label: <ML k="cvar">ES 95</ML>, value: usd(calc.es95 * nav), tone: 'bad', hint: 'средний убыток в 5% худших дней' },
        { label: <ML k="sharpe">Sharpe</ML>, value: fmt(curSt.sharpe, 2), hint: 'ваши веса, тест-период' },
        { label: <ML k="mdd">Max drawdown</ML>, value: pct(curSt.mdd, 1), tone: 'bad', hint: 'ваши веса, тест-период' },
        { label: <ML k="alDiv">Эффективное число активов</ML>, value: fmt(1 / W.reduce((a, w) => a + w * w, 0), 1), hint: `из ${W.length}; 1/Σw²` },
        { label: <ML k="pfDiv">Выигрыш от диверсификации</ML>, value: pct(1 - calc.vol / rows.reduce((a, r) => a + r.w * r.vol, 0), 0), hint: 'насколько риск ниже суммы рисков позиций' },
      ]} />
      <WhatIf pos={pos} years={p.years} onApply={(ps) => setParam('holdings', serialize(ps))} />
      <Alerts rows={rows} corr={calc.corr} ids={ids} />
      <HoldingsTable rows={rows} nav={nav} />
      <Allocation rows={rows} />
      <Lazy minHeight={360}><Methods calc={calc} p={p} W={W} /></Lazy>
      <Lazy minHeight={360}><Frontier calc={calc} W={W} ids={ids} /></Lazy>
      <Lazy minHeight={360}><Rebalance rows={rows} calc={calc} p={p} nav={nav} setParam={setParam} /></Lazy>
      <Lazy minHeight={360}><RiskBlock calc={calc} rows={rows} nav={nav} data={data} ids={ids} W={W} p={p} /></Lazy>
      <Lazy minHeight={360}><Shocks pos={pos} years={p.years} /></Lazy>
      <Lazy minHeight={360}><IncomeBlock rows={rows} /></Lazy>
      <Lazy minHeight={360}><PortfolioNews ids={ids} /></Lazy>
      <div className="tm-src al-last">Источники: Yahoo Finance (yfinance), Binance. Все расчёты — статистика прошлых цен. Не является инвестиционной рекомендацией.</div>
    </>
  )
}
type Row = ReturnType<typeof useRowsType>
function useRowsType() { return null as unknown as { id: string; amount: number; cost: number | null; i: number; s: Series; px: number; units: number; r1d: number; r1m: number; rytd: number; r1y: number; s200: number; rsi: number; fromHi: number; pnl: number; dv: ReturnType<typeof divStats>; inc: number; w: number; rc: number; vol: number; earn: number; sector: string } }
type Calc = { A: Aligned; T: number; C: number[][]; C1: number[][]; mu: number[]; port: number[]; beta: number; var95: number; var99: number; es95: number; vol: number; rc: number[]; corr: number[][]; res: { m: (typeof METHODS)[number]; bt: ReturnType<typeof backtest> }[]; spyBt: ReturnType<typeof backtest>; b6040: ReturnType<typeof backtest>; startAt: number; targets: { key: string; w: number[] }[]; yields: (number[] | null)[] }

/* ---------------- сигналы-факты ---------------- */
function Alerts({ rows, corr, ids }: { rows: Row[]; corr: number[][]; ids: string[] }) {
  const items: { t: 'warn' | 'info' | 'good'; text: string }[] = []
  for (const r of rows) {
    const g = assetById(r.id)!.group
    if (r.w > (g === 'index' || g === 'bond' ? 0.6 : 0.25)) items.push({ t: 'warn', text: `${tk(r.id)} — ${pct(r.w, 0)} портфеля: высокая концентрация в одном активе.` })
    if (r.rc > r.w * 1.6 && r.rc > 0.15) items.push({ t: 'warn', text: `${tk(r.id)} даёт ${pct(r.rc, 0)} риска портфеля при доле ${pct(r.w, 0)}.` })
    if (Number.isFinite(r.s200) && r.px < r.s200 * 0.97) items.push({ t: 'info', text: `${tk(r.id)} ниже 200-дневной средней (${sgn(r.px / r.s200 - 1)}): долгосрочный тренд нисходящий.` })
    if (r.fromHi < -0.3) items.push({ t: 'info', text: `${tk(r.id)} на ${pct(-r.fromHi, 0)} ниже годового максимума.` })
    if (r.rsi > 75) items.push({ t: 'info', text: `${tk(r.id)}: RSI ${r.rsi.toFixed(0)} — перекупленность.` })
    if (r.rsi < 25) items.push({ t: 'info', text: `${tk(r.id)}: RSI ${r.rsi.toFixed(0)} — перепроданность.` })
    if (r.earn >= 0 && r.earn <= 14) items.push({ t: 'warn', text: `${tk(r.id)}: отчёт через ${r.earn} дн. — возможен сильный ход цены.` })
    if (r.dv && r.dv.cuts.length && r.dv.cuts[r.dv.cuts.length - 1] >= +r.s.last.slice(0, 4) - 2) items.push({ t: 'warn', text: `${tk(r.id)}: дивиденд снижали в ${r.dv.cuts[r.dv.cuts.length - 1]} г.` })
    if (Number.isFinite(r.pnl) && r.pnl / (r.amount - r.pnl) < -0.25) items.push({ t: 'info', text: `${tk(r.id)}: позиция в убытке ${sgn(r.pnl / (r.amount - r.pnl), 0)} от цены покупки.` })
  }
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (corr[i][j] > 0.8) items.push({ t: 'info', text: `${tk(ids[i])} и ${tk(ids[j])} сильно связаны (корреляция ${corr[i][j].toFixed(2)}) — диверсификация между ними слабая.` })
  if (!rows.some((r) => ['bond', 'commodity'].includes(assetById(r.id)!.group))) items.push({ t: 'info', text: 'В портфеле нет облигаций и сырья — защитных активов на случай падения акций.' })
  const lead = (x: string) => { const k = rows.map((r) => tk(r.id)).find((n) => x.startsWith(n)); return k ? <><b>{k}</b>{x.slice(k.length)}</> : x }
  return (
    <Panel title={<Cap k="alAlerts" sub={items.length || undefined}>Сигналы по портфелю</Cap>}>
      {items.length ? <ul className="tm-alerts is-2">{items.map((x, i) => <li key={i} style={{ '--c': x.t === 'warn' ? 'var(--warn)' : 'var(--s1)' } as CSSProperties}><span>{lead(x.text)}</span></li>)}</ul> : <div className="text-[14px] text-fg-3">Заметных отклонений нет.</div>}
    </Panel>
  )
}

/* ---------------- таблица позиций ---------------- */
const goAnalysis = (id: string) => {
  try { const k = 'mml:params:asset-analysis', cur = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...cur, profile: id, mode: 'real' })) } catch { /* */ }
  location.hash = '#/m/asset-analysis'
}
function HoldingsTable({ rows, nav }: { rows: Row[]; nav: number }) {
  const mxRc = Math.max(0.01, ...rows.map((r) => r.rc))
  return (
    <Panel title={<Cap k="alHoldings">Позиции: доходность, риск, тренд</Cap>} actions={<CsvButton rows={() => rows.map((r) => ({ asset: tk(r.id), amount: r.amount, weight: r.w, price: r.px, units: r.units, r1d: r.r1d, r1m: r.r1m, ytd: r.rytd, r1y: r.r1y, vol: r.vol, riskShare: r.rc, pnl: r.pnl, divIncome: r.inc }))} />}>
      <div className="tm-scroll">
        <table className="tt is-tight">
          <thead><tr><Th>Актив</Th><Th r>Сумма</Th><Th r>Доля</Th><Th r>Вклад в риск</Th><Th r>Цена</Th><Th r>1Д</Th><Th r>1М</Th><Th r>YTD</Th><Th r>1Г</Th><Th r>Волат.</Th><Th r>vs SMA200</Th><Th r>RSI</Th><Th r>P&L</Th><Th r>Див./год</Th><Th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><Sq c={serie(r.i)} /><span className="name">{tk(r.id)}</span><span>{r.sector}</span></td>
              <td className="r">{usd(r.amount)}</td><td className="r">{pct(r.w, 1)}</td>
              <td className={'r ' + (r.rc > r.w * 1.3 ? 'text-bad' : '')}><span className="al-rc"><Bar x={r.rc / mxRc} c={r.rc > r.w * 1.3 ? 'var(--bad)' : 'var(--s1)'} />{pct(r.rc, 1)}</span></td>
              <td className="r">{fmt(r.px, r.px > 1000 ? 0 : 2)}</td>
              {[r.r1d, r.r1m, r.rytd, r.r1y].map((v, k) => <td key={k} className={'r ' + tone(v)}>{sgn(v)}</td>)}
              <td className="r">{pct(r.vol, 0)}</td>
              <td className={'r ' + tone(r.px / r.s200 - 1)}>{sgn(r.px / r.s200 - 1)}</td>
              <td className={'r ' + (r.rsi > 70 ? 'text-bad' : r.rsi < 30 ? 'text-good' : '')}>{r.rsi.toFixed(0)}</td>
              <td className={'r ' + tone(r.pnl)}>{Number.isFinite(r.pnl) ? usd(r.pnl) : '—'}</td>
              <td className="r">{r.inc ? usd(r.inc) : '—'}</td>
              <td className="r"><button type="button" className="tm-act" onClick={() => goAnalysis(r.id)}>Анализ</button></td>
            </tr>))}
            <tr className="is-total"><td>Итого</td><td className="r">{usd(nav)}</td><td className="r">100%</td><td className="r">100%</td><td colSpan={11} /></tr>
          </tbody>
        </table>
      </div>
      <p className="tm-note">Вклад в риск — какая доля волатильности портфеля приходится на позицию (с учётом корреляций). Красным — вклад заметно больше доли. «Анализ» открывает полный разбор актива.</p>
    </Panel>
  )
}

/* ---------------- распределение ---------------- */
function Bars({ items }: { items: { name: string; v: number; v2?: number; c?: string }[] }) {
  const mx = Math.max(...items.map((x) => Math.max(x.v, x.v2 ?? 0)), 0.01)
  return (
    <div className="tm-rows">{items.map((x) => (
      <div key={x.name} className="tm-row grid-cols-[112px_minmax(0,1fr)_44px]">
        <span className="truncate" title={x.name}>{x.c && <Sq c={x.c} />}{x.name}</span>
        <span className="grid gap-[3px]"><Bar x={x.v / mx} />{x.v2 !== undefined && <Bar x={x.v2 / mx} c="var(--bad)" />}</span>
        <span className="num text-right font-semibold">{pct(x.v, 0)}</span>
      </div>))}</div>
  )
}
function Allocation({ rows }: { rows: Row[] }) {
  const by = (key: (r: Row) => string) => Object.entries(rows.reduce((a, r) => { const k = key(r); a[k] = (a[k] ?? 0) + r.w; return a }, {} as Record<string, number>)).map(([name, v]) => ({ name, v })).sort((a, b) => b.v - a.v)
  return (
    <div className="tm-3">
      <Panel title={<Cap k="alRc">Доля и вклад в риск</Cap>}>
        <Bars items={rows.slice().sort((a, b) => b.w - a.w).map((r) => ({ name: tk(r.id), v: r.w, v2: Math.max(0, r.rc), c: serie(r.i) }))} />
        <div className="tm-keys mt-4!"><span><Sq c="var(--accent)" />доля капитала</span><span><Sq c="var(--bad)" />доля риска</span></div>
      </Panel>
      <Panel title={<Cap k="alAlloc">По классам активов</Cap>}><Bars items={by((r) => GROUP_LABEL[assetById(r.id)!.group])} /></Panel>
      <Panel title={<Cap k="alAlloc">По секторам</Cap>}><Bars items={by((r) => r.sector)} /></Panel>
    </div>
  )
}

/* ---------------- методы построения портфеля ---------------- */
const MCOL: Record<string, string> = { cur: 'var(--accent)', eq: 'var(--s1)', iv: 'var(--s2)', mv: 'var(--s3)', rp: 'var(--s4)', ms: 'var(--s5)', mom: 'var(--s6)', div: 'var(--s7)', spy: 'var(--fg-3)', b6040: 'var(--s8)' }
function Methods({ calc, p, W }: { calc: Calc; p: P; W: number[] }) {
  const [show, setShow] = useState<'main' | 'all'>('main')
  const A = calc.A, n0 = calc.startAt
  const curves = [...calc.res.map((x) => ({ key: x.m.key, label: x.m.label, c: x.bt.curve })), { key: 'spy', label: 'S&P 500 (SPY)', c: calc.spyBt.curve }, { key: 'b6040', label: '60/40 (SPY/IEF)', c: calc.b6040.curve }]
  const st = curves.map((x) => ({ ...x, st: curveStats(x.c, p.rf) }))
  const best = st.slice().sort((a, b) => (b.st.sharpe || -9) - (a.st.sharpe || -9))[0].key
  const len = curves[0].c.length, step = Math.max(1, Math.floor(len / 500))
  const data = useMemo(() => { const o: Record<string, number>[] = []; for (let k = 0; k < len; k += step) { const r: Record<string, number> = { k }; for (const c of curves) r[c.key] = c.c[k] * 10000; o.push(r) } return o }, [calc]) // eslint-disable-line react-hooks/exhaustive-deps
  const keys = show === 'all' ? curves.map((c) => c.key) : ['cur', 'spy', 'b6040', best]
  const dt = (k: number) => fmtDate(A.dates[n0 + 1 + Math.round(k)] ?? '')
  void W
  return (
    <Panel title={<Cap k="alMethods" sub={<>тест {dt(0)} — {dt(len - 1)}</>}>Методы построения портфеля</Cap>} actions={<Segmented value={show} onChange={setShow} options={[{ value: 'main', label: 'Ваш, рынок, лучший' }, { value: 'all', label: `Все ${curves.length}` }]} />}>
      <LineChartBox data={data} x="k" height={360} logY xFmt={dt} refY={[{ v: 10000, label: '$10 000' }]} series={[...new Set(keys)].map((k) => ({ key: k, name: curves.find((c) => c.key === k)!.label, color: MCOL[k], width: k === 'cur' ? 2.6 : k === best ? 2 : 1.3, dash: k === 'spy' || k === 'b6040' }))} />
      <div className="tm-scroll mt-3">
        <table className="tt">
          <thead><tr><Th>Метод</Th><Th r>Из $10 000</Th><Th r>CAGR</Th><Th r>Волат.</Th><Th r>Sharpe</Th><Th r>Max DD</Th><Th r>VaR 95</Th><Th r>Calmar</Th><Th>Как работает</Th></tr></thead>
          <tbody>{st.map((x) => (
            <tr key={x.key} className={x.key === 'cur' ? 'is-on' : undefined}>
              <td><Sq c={MCOL[x.key]} />{x.label}{x.key === best && <span className="tm-tag is-accent">лучший Sharpe</span>}</td>
              <td className={'r ' + tone(x.st.total)}>{usd(10000 * (1 + x.st.total))}</td><td className="r">{pct(x.st.cagr, 1)}</td><td className="r">{pct(x.st.vol, 0)}</td>
              <td className="r">{fmt(x.st.sharpe, 2)}</td><td className="r text-bad">{pct(x.st.mdd, 1)}</td><td className="r">{pct(x.st.var95, 2)}</td><td className="r">{fmt(x.st.calmar, 2)}</td>
              <td className="wrap min-w-[280px] font-normal! text-[13px] text-fg-3">{METHODS.find((m) => m.key === x.key)?.note ?? (x.key === 'spy' ? 'Эталон: индекс S&P 500.' : 'Классика: 60% акций (SPY), 40% облигаций (IEF).')}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="tm-note">Walk-forward: в первый торговый день каждого месяца веса считаются только по прошлому году данных, затем держатся месяц. Комиссия {p.fee}% с оборота, лимит доли одного актива {p.cap}% (для минимума дисперсии и максимума Sharpe). Свободные деньги приносят безрисковую ставку {pct(p.rf, 1)}. Шорт не используется.</div>
    </Panel>
  )
}

/* ---------------- граница эффективности ---------------- */
function Frontier({ calc, W, ids }: { calc: Calc; W: number[]; ids: string[] }) {
  const T = calc.T, from = Math.max(0, T - 252)
  const { C, mu } = useMemo(() => covMatrix(calc.A.R, from, T), [calc, from, T])
  const pt = (w: number[]) => ({ x: Math.sqrt(pVar(C, w)) * 100, y: w.reduce((a, x, i) => a + x * mu[i], 0) * 100 })
  const cloud = useMemo(() => randomPortfolios(C, mu, 500), [C, mu])
  const marks = [{ ...pt(W), label: 'ваш портфель' }, ...calc.targets.filter((t) => ['mv', 'rp', 'ms', 'eq'].includes(t.key)).map((t) => ({ ...pt(t.w), label: METHODS.find((m) => m.key === t.key)!.label }))]
  const single = ids.map((id, i) => ({ ...pt(ids.map((_, k) => (k === i ? 1 : 0))), label: tk(id) }))
  return (
    <div className="tm-2w">
      <Panel title={<Cap k="alFrontier" sub={<>{cloud.length} случайных портфелей</>}>Риск и доходность за последний год</Cap>}>
        <ScatterBox data={cloud.map((c) => ({ vol: c.vol, ret: c.ret }))} x="vol" y="ret" height={380} xLabel="волатильность, % годовых" yLabel="доходность, % годовых" color="var(--fg-3)" highlight={[marks[0], ...single].map((m) => ({ x: m.x, y: m.y, label: m.label }))} />
        <div className="tm-note">Каждая точка — портфель из ваших активов со случайными долями. Верхний левый край облака — граница эффективности. Выделены ваш портфель и отдельные активы, методы в таблице справа. Доходность прошлого года не повторяется автоматически.</div>
      </Panel>
      <Panel title={<Cap k="alTarget" sub="на последний год">Целевые доли по методам</Cap>}>
        <div className="tm-scroll">
          <table className="tt is-tight">
            <thead><tr><Th>Актив</Th><Th r>Ваш</Th>{['eq', 'iv', 'mv', 'rp', 'ms', 'mom', 'div'].map((k) => <Th key={k} r>{({ eq: 'Равн.', iv: '1/σ', mv: 'Мин.σ', rp: 'Пар.риск', ms: 'Макс.Sh', mom: 'Моментум', div: 'Дивид.' } as Record<string, string>)[k]}</Th>)}</tr></thead>
            <tbody>{ids.map((id, i) => <tr key={id}><td><Sq c={serie(i)} /><span className="name">{tk(id)}</span></td><td className="r font-semibold">{pct(W[i], 0)}</td>{['eq', 'iv', 'mv', 'rp', 'ms', 'mom', 'div'].map((k) => { const w = calc.targets.find((t) => t.key === k)!.w[i]; return <td key={k} className="r" style={{ background: w > 0.0049 ? `color-mix(in srgb, var(--accent) ${Math.round(5 + w * 65)}%, var(--surface))` : undefined }}>{w > 0.0049 ? pct(w, 0) : '·'}</td> })}</tr>)}
              <tr className="is-quiet"><td>Деньги</td><td className="r">0%</td>{['eq', 'iv', 'mv', 'rp', 'ms', 'mom', 'div'].map((k) => { const s = calc.targets.find((t) => t.key === k)!.w.reduce((a, b) => a + b, 0); return <td key={k} className="r">{1 - s > 0.005 ? pct(1 - s, 0) : '·'}</td> })}</tr>
              {[['волат.', (w: number[]) => pct(Math.sqrt(pVar(C, w)), 0)], ['доход. 1г', (w: number[]) => pct(w.reduce((a, x, i) => a + x * mu[i], 0), 0)]].map(([n, f]) => <tr key={n as string} className="is-quiet"><td>{n as string}</td><td className="r">{(f as (w: number[]) => string)(W)}</td>{['eq', 'iv', 'mv', 'rp', 'ms', 'mom', 'div'].map((k) => <td key={k} className="r">{(f as (w: number[]) => string)(calc.targets.find((t) => t.key === k)!.w)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}

/* ---------------- ребалансировка ---------------- */
function Rebalance({ rows, calc, p, nav, setParam }: { rows: Row[]; calc: Calc; p: P; nav: number; setParam: ViewProps<P>['setParam'] }) {
  const tw = calc.targets.find((t) => t.key === p.target)?.w ?? rows.map((r) => r.w)
  const total = nav + p.cash
  const trades = rows.map((r, i) => { const want = tw[i] * total, d = want - r.amount; return { r, want, d, units: d / r.px } })
  const turnover = trades.reduce((a, x) => a + Math.abs(x.d), 0)
  const cashLeft = total - tw.reduce((a, b) => a + b, 0) * total
  return (
    <Panel title={<Cap k="alRebal">Калькулятор ребалансировки</Cap>}>
      <div className="tm-deal mb-3 text-[14px]">
        <span className="text-fg-2">Целевые доли</span>
        <select className={inputCls + ' !w-auto max-w-full'} value={p.target} onChange={(e) => setParam('target', e.target.value)}>{METHODS.map((m) => <option key={m.key} value={m.key}>{m.key === 'cur' ? 'Текущие доли (довнести деньги пропорционально)' : m.label}</option>)}</select>
        <span className="text-fg-2">Добавить денег, $</span><div className="w-32"><NumInput value={p.cash} min={0} step={500} onChange={(v) => setParam('cash', v)} /></div>
      </div>
      <div className="tm-scroll">
        <table className="tt">
          <thead><tr><Th>Актив</Th><Th r>Сейчас</Th><Th r>Доля сейчас</Th><Th r>Цель</Th><Th r>Цель, $</Th><Th r>Сделка, $</Th><Th r>Кол-во</Th></tr></thead>
          <tbody>{trades.map((x, i) => (
            <tr key={x.r.id}><td><Sq c={serie(x.r.i)} /><span className="name">{tk(x.r.id)}</span></td><td className="r">{usd(x.r.amount)}</td><td className="r">{pct(x.r.w, 1)}</td><td className="r">{pct(tw[i], 1)}</td><td className="r">{usd(x.want)}</td>
              <td className={'r font-semibold ' + (Math.abs(x.d) < 1 ? 'text-fg-3' : x.d > 0 ? 'text-good' : 'text-bad')}>{Math.abs(x.d) < 1 ? '—' : (x.d > 0 ? 'купить ' : 'продать ') + usd(Math.abs(x.d))}</td>
              <td className="r">{Math.abs(x.d) < 1 ? '' : fmt(Math.abs(x.units), Math.abs(x.units) < 10 ? 4 : 1)}</td></tr>))}
            {cashLeft > 1 && <tr className="is-quiet"><td>Деньги (вне рынка)</td><td colSpan={3} /><td className="r">{usd(cashLeft)}</td><td colSpan={2} /></tr>}
          </tbody>
        </table>
      </div>
      <div className="tm-note">Оборот {usd(turnover)} ({pct(turnover / total, 0)} портфеля), комиссия ≈ {usd(turnover * p.fee / 100)}. Количество — по последней цене закрытия. Это арифметика для выбранного метода, а не совет совершать сделки. Налоги на прибыль при продаже не учитываются.</div>
    </Panel>
  )
}

/* ---------------- риск: корреляции, стресс, прогноз ---------------- */
function RiskBlock({ calc, rows, nav, data, ids, W, p }: { calc: Calc; rows: Row[]; nav: number; data: Record<string, Series>; ids: string[]; W: number[]; p: P }) {
  void rows
  const stress = REAL_STRESS.map((st) => {
    const r = ids.map((id) => { const s = data[id], a = idxOnOrBefore(s.t, st.from), b = idxOnOrBefore(s.t, st.to); return a < 0 || s.t[0] > st.from ? NaN : s.c[b] / s.c[a] - 1 })
    const ok = r.every(Number.isFinite), port = ok ? r.reduce((a, x, i) => a + W[i] * x, 0) : NaN
    const sp = (() => { const s = data.spy, a = idxOnOrBefore(s.t, st.from), b = idxOnOrBefore(s.t, st.to); return s.c[b] / s.c[a] - 1 })()
    return { ...st, port, sp, r }
  })
  const fc = useMemo(() => {
    const R = calc.port, H = p.horizon, N = 3000, rng = makeRng(17), fin: number[] = [], snaps: number[][] = Array.from({ length: 13 }, () => [])
    for (let k = 0; k < N; k++) { let v = 1; for (let t = 1; t <= H; t++) { v *= 1 + R[rng.int(R.length)]; const q = (t * 12) / H; if (Number.isInteger(q)) snaps[q].push(v) } fin.push(v) }
    fin.sort((a, b) => a - b)
    const fan = snaps.map((a, q) => { const o = q === 0 ? [1] : a.sort((x, y) => x - y); return { t: Math.round((q * H) / 12), p05: nav * quantile(o, 0.05, true), p25: nav * quantile(o, 0.25, true), p50: nav * quantile(o, 0.5, true), p75: nav * quantile(o, 0.75, true), p95: nav * quantile(o, 0.95, true) } })
    return { fan, pLoss: fin.filter((v) => v < 1).length / N, p05: quantile(fin, 0.05, true), p50: quantile(fin, 0.5, true), p95: quantile(fin, 0.95, true), pDown20: fin.filter((v) => v < 0.8).length / N }
  }, [calc, p.horizon, nav])
  return (
    <>
      <div className="tm-2w">
        <Panel title={<Cap k="cmpCorr" sub={<>{calc.A.dates.length} дней</>}>Корреляции позиций</Cap>}>
          <CorrTable names={ids.map(tk)} C={calc.corr} />
        </Panel>
        <Panel title={<Cap k="pfStress">Стресс-тесты на реальных кризисах</Cap>}>
          <div className="tm-scroll"><table className="tt is-tight">
            <thead><tr><Th>Период</Th><Th r>Портфель</Th><Th r>SPY</Th><Th>Худшая позиция</Th></tr></thead>
            <tbody>{stress.map((s) => { const wi = s.r.reduce((b, v, i) => (v < s.r[b] ? i : b), 0); return (
              <tr key={s.name}><td>{s.name}<small>{fmtDate(s.from)} — {fmtDate(s.to)}</small></td>
                <td className={'r ' + tone(s.port)}>{Number.isFinite(s.port) ? <><b className="font-semibold">{sgn(s.port)}</b><small>{usd(s.port * nav)}</small></> : 'нет истории'}</td>
                <td className={'r ' + tone(s.sp)}>{sgn(s.sp)}</td><td>{Number.isFinite(s.port) ? <>{tk(ids[wi])}<small>{sgn(s.r[wi], 0)}</small></> : ''}</td></tr>) })}</tbody>
          </table></div>
          <div className="tm-note">Что было бы с текущими долями портфеля в реальные кризисы (фактические цены от начала до дна периода).</div>
        </Panel>
      </div>
      <Panel title={<Cap k="alFc" sub="бутстреп реальных дней портфеля">Прогноз стоимости через {p.horizon} торговых дней</Cap>}>
        <div className="tm-a items-center">
          <LineChartBox data={fc.fan} x="t" height={320} xLabel="торговых дней вперёд" refY={[{ v: nav, label: 'сейчас' }]}
            series={[{ key: 'p95', name: '95%', color: 'var(--d3)', dash: true }, { key: 'p75', name: '75%', color: 'var(--d3)' }, { key: 'p50', name: 'медиана', color: 'var(--accent)', width: 2.5 }, { key: 'p25', name: '25%', color: 'var(--d3)' }, { key: 'p05', name: '5%', color: 'var(--d3)', dash: true }]} />
          <Stats items={[
            { label: <ML k="fcMedian">Медиана</ML>, value: usd(nav * fc.p50), tone: 'accent', hint: sgn(fc.p50 - 1) },
            { label: <ML k="fcLoss">P(убыток)</ML>, value: pct(fc.pLoss, 0), tone: 'bad' },
            { label: <ML k="fcQ">Плохой сценарий (5%)</ML>, value: usd(nav * fc.p05), hint: sgn(fc.p05 - 1) },
            { label: <ML k="fcQ">Хороший сценарий (95%)</ML>, value: usd(nav * fc.p95), hint: sgn(fc.p95 - 1) },
            { label: <ML k="fcLoss">P(падение {">"} 20%)</ML>, value: pct(fc.pDown20, 1), tone: 'bad' },
          ]} />
        </div>
        <div className="tm-note">3000 траекторий из реальных дневных доходностей портфеля с текущими долями за {calc.A.dates.length} дней. Статистика прошлого, а не предсказание.</div>
      </Panel>
    </>
  )
}

/* ---------------- дивидендный доход ---------------- */
const MON = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
function IncomeBlock({ rows }: { rows: Row[] }) {
  const payers = rows.filter((r) => r.dv)
  if (!payers.length) return null
  const byMonth = MON.map((m, k) => {
    const row: Record<string, number | string> = { m, k }
    for (const r of payers) { const last = r.s.last, from = String(+last.slice(0, 4) - 1) + last.slice(4); row[r.id] = (r.s.div ?? []).filter(([d]) => d > from && +d.slice(5, 7) - 1 === k).reduce((a, [, x]) => a + x * r.units, 0) }
    row.total = payers.reduce((a, r) => a + (row[r.id] as number), 0)
    return row
  })
  const total = payers.reduce((a, r) => a + r.inc, 0)
  void rawPrices
  return (
    <Panel title={<Cap k="alInc" sub={<>{usd(total)} в год</>}>Дивидендный доход портфеля</Cap>}>
      <div className="tm-2 tm-gap">
        <div>
          <H>По месяцам, $<span className="tm-sub">по графику выплат последних 12 мес.</span></H>
          <div className="tm-months">{byMonth.map((x) => { const mx = Math.max(...byMonth.map((y) => y.total as number), 1); return <div key={x.m as string}><span>{(x.total as number) > 0 ? Math.round(x.total as number) : ''}</span><i style={{ height: `${((x.total as number) / mx) * 154}px` }} /><span>{x.m}</span></div> })}</div>
        </div>
        <div className="tm-scroll"><table className="tt">
          <thead><tr><Th>Актив</Th><Th r>Доходность</Th><Th r>В год</Th><Th r>Рост 5 лет</Th><Th r>Лет роста</Th></tr></thead>
          <tbody>{payers.map((r) => <tr key={r.id}><td><Sq c={serie(r.i)} /><span className="name">{tk(r.id)}</span></td><td className="r">{pct(r.dv!.yNow, 2)}</td><td className="r">{usd(r.inc)}</td><td className={'r ' + tone(r.dv!.cagr5)}>{Number.isFinite(r.dv!.cagr5) ? sgn(r.dv!.cagr5) : '—'}</td><td className="r">{r.dv!.streak}</td></tr>)}</tbody>
        </table></div>
      </div>
      <div className="tm-note">Доход = количество бумаг × выплаты за последние 12 месяцев. Будущие выплаты могут измениться; налоги не учтены.</div>
    </Panel>
  )
}

/* ---------------- новости по позициям ---------------- */
function PortfolioNews({ ids }: { ids: string[] }) {
  const news = useNews()
  const [only, setOnly] = useState('all')
  const items = news.items.filter((n) => ids.includes(n.asset) && (only === 'all' || n.asset === only)).slice(0, 40)
  return (
    <Panel title={<Cap k="alNews" sub={news.items.filter((n) => ids.includes(n.asset)).length}>Новости по позициям</Cap>} actions={<select className={inputCls + ' !w-auto'} value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Новости какой позиции"><option value="all">Все позиции</option>{ids.map((id) => <option key={id} value={id}>{tk(id)}</option>)}</select>}>
      {items.length ? <div className="tm-feed" tabIndex={0} role="region" aria-label="Новости по позициям"><ul className="tm-news is-2">{items.map((n, i) => (
        <li key={i}><a href={n.url} target="_blank" rel="noopener noreferrer">
          <span className="m"><span className="tm-tag is-accent">{tk(n.asset)}</span><span>{timeAgo(n.time)}</span><span>{n.source}</span></span>
          <span className="h">{n.title}</span>{n.summary && <span className="s">{n.summary}</span>}</a></li>))}</ul></div>
        : <div className="tm-wait">{news.running ? 'Сканер собирает новости…' : 'Новостей по позициям не найдено.'}</div>}
      <div className="tm-note">Yahoo Finance (обновляется вместе с ценами), GDELT и Hacker News (при открытии сайта). Оценка влияния каждой новости — в «Анализе актива».</div>
    </Panel>
  )
}

export const model = defineModel<P>({
  id: 'aladdin',
  name: 'Мини-Aladdin · управление портфелем',
  category: 'terminal',
  type: 'stochastic',
  View,
  order: 0,
  summary: 'Портфель на реальных ценах в одном окне: позиции и P&L, распределение по классам и секторам, вклад в риск, сигналы-факты, 8 методов построения портфеля с walk-forward тестом (паритет риска, минимум дисперсии, максимум Sharpe, моментум, дивидендный), граница эффективности, калькулятор ребалансировки, корреляции, стресс-тесты, прогноз, дивидендный доход и новости по позициям.',
  paramsSchema: [
    { key: 'holdings', label: 'Позиции (тикер сумма [цена покупки])', kind: 'text', multiline: true, default: 'spy 30000\nnvda 15000\naapl 10000\nmsft 10000\nko 8000\nbtc 7000\ngold 10000\nief 10000',
      details: D('Состав портфеля: по строке на позицию — тикер или id актива, текущая сумма в долларах и, необязательно, средняя цена покупки за 1 бумагу. Удобнее редактировать таблицей «Позиции портфеля» на странице.', 'Не число.', 'Не число.', '5–15 позиций из разных классов: акции, индексы, облигации, золото, крипта.', 'nvda 15000 120 — позиция NVIDIA на $15 000, куплена по $120.') },
    { key: 'years', label: 'История для расчётов, лет', kind: 'number', min: 2, max: 9, step: 1, default: 5,
      details: D('Сколько лет общей истории цен используется для риска, корреляций и теста методов. Первый год теста уходит на «разогрев» оценок.', 'Больше рыночных режимов, но старые данные могут быть менее актуальны.', 'Оценки свежее, но шумнее; тест методов короче.', '3–7 лет.', '5 лет: тест методов идёт 4 года (2022–2026), включая медвежий 2022 год.', 'T = \\hl{Y}') },
    { key: 'rf', label: 'Безрисковая ставка', kind: 'number', min: 0, max: 0.08, step: 0.0025, default: 0.04,
      details: D('Доходность «без риска» (казначейские векселя США): с ней сравнивается доходность в Sharpe, её же приносят свободные деньги в тесте.', 'Sharpe ниже: риск должен окупаться сильнее.', 'Sharpe выше.', '0,03–0,05 в 2023–2026 гг.', 'При 4% портфель с доходностью 10% и волатильностью 15% имеет Sharpe 0,4.', '\\text{Sharpe} = \\frac{R - \\hl{r_f}}{\\sigma}') },
    { key: 'cap', label: 'Лимит доли одного актива, %', kind: 'number', min: 15, max: 100, step: 5, default: 40,
      details: D('Максимальная доля одного актива в методах «Минимальная дисперсия» и «Максимум Sharpe». Без лимита оптимизатор часто кладёт почти всё в 1–2 актива.', 'Оптимизатор свободнее — портфель концентрированнее.', 'Портфель вынужденно диверсифицирован.', '25–50%.', 'Лимит 40% при 8 активах: минимум 3 актива в портфеле.', 'w_i \\le \\hl{c}') },
    { key: 'fee', label: 'Комиссия, % с оборота', kind: 'number', min: 0, max: 1, step: 0.01, default: 0.05,
      details: D('Издержки ребалансировки: процент от суммы сделок при каждой ежемесячной перестройке портфеля.', 'Активные методы (моментум) теряют больше.', 'Ближе к идеальному миру.', '0,02–0,1%.', 'Оборот 20% в месяц × 0,1% = 0,24% в год потерь.', 'V \\leftarrow V(1 - \\hl{f}\\cdot \\text{оборот}/2)') },
    { key: 'target', label: 'Ребалансировка: целевой метод', kind: 'select', default: 'rp', options: METHODS.map((m) => ({ value: m.key, label: m.label })),
      details: D('К каким долям считать сделки в калькуляторе ребалансировки.', 'Не число.', 'Не число.', 'Паритет риска и обратная волатильность — устойчивые методы; максимум Sharpe чувствителен к прошлому году.', 'Выбрали «Паритет риска» — калькулятор покажет, что купить и продать, чтобы каждый актив давал равный вклад в риск.') },
    { key: 'cash', label: 'Добавить денег, $', kind: 'number', min: 0, max: 10000000, step: 500, default: 0,
      details: D('Новые деньги, которые нужно распределить при ребалансировке.', 'Больше покупок, меньше продаж.', 'Ребалансировка только перестановкой.', 'Ежемесячное пополнение.', '+$5 000 при цели «Текущие доли» — покупки пропорционально текущим долям.') },
    { key: 'horizon', label: 'Горизонт прогноза, дней', kind: 'number', min: 5, max: 756, step: 1, default: 252,
      details: D('На сколько торговых дней вперёд строится распределение стоимости портфеля.', 'Шире веер, выше вероятность и прибыли, и крупного убытка.', 'Уже веер.', '21 (месяц), 63 (квартал), 252 (год).', '252 дня ≈ 1 календарный год.', 'H = \\hl{h}') },
  ],
  presets: [
    { name: 'Сбалансированный', params: { holdings: 'spy 30000\nnvda 15000\naapl 10000\nmsft 10000\nko 8000\nbtc 7000\ngold 10000\nief 10000' }, note: 'Акции, индекс, облигации, золото, немного крипты' },
    { name: 'Технологии и AI', params: { holdings: 'nvda 25000\nmsft 20000\ngoogl 15000\nmeta 15000\namd 10000\navgo 10000\npltr 5000' }, note: 'Концентрированный техно-портфель' },
    { name: 'Дивидендный', params: { holdings: 'ko 20000\nmcd 20000\njpm 20000\nmsft 15000\naapl 10000\nlqd 15000', target: 'div' }, note: 'Компании с растущими дивидендами и корпоративные облигации' },
    { name: 'Всепогодный', params: { holdings: 'spy 30000\nief 40000\ngold 15000\nsilver 7500\nqqq 7500', target: 'rp' }, note: 'Идея All Weather: облигации, золото, акции' },
    { name: 'Крипто', params: { holdings: 'btc 50000\neth 25000\nsol 15000\nxrp 10000' }, note: 'Только криптовалюты' },
  ],
  explanation: {
    what: 'Упрощённая версия систем управления портфелем вроде BlackRock Aladdin: всё о портфеле в одном окне на реальных ценах Yahoo Finance и Binance. Портфель задаётся суммами по активам; дальше считаются риск (волатильность, бета, VaR, вклад каждого актива в риск), распределение по классам и секторам, сигналы, тест 8 методов построения портфеля без заглядывания в будущее, граница эффективности, калькулятор ребалансировки, стресс-тесты на реальных кризисах, прогноз бутстрепом и дивидендный доход.',
    formulas: [
      { tex: '\\sigma_p = \\sqrt{w^\\top \\Sigma w}', caption: 'Волатильность портфеля через ковариационную матрицу' },
      { tex: 'RC_i = \\frac{w_i (\\Sigma w)_i}{w^\\top \\Sigma w}', caption: 'Вклад актива в риск: сумма по всем активам = 100%' },
      { tex: '\\min_w w^\\top\\Sigma w \\;\\; \\text{или}\\;\\; \\max_w \\frac{w^\\top\\mu - r_f}{\\sqrt{w^\\top\\Sigma w}},\\quad \\sum w_i = 1,\\; 0\\le w_i\\le c', caption: 'Минимальная дисперсия и максимум Sharpe' },
      { tex: 'RC_1 = RC_2 = \\dots = RC_n = \\tfrac1n', caption: 'Паритет риска' },
    ],
    watch: 'Сравните «Вклад в риск» с долями: у крипты и NVIDIA риск обычно в 2–3 раза больше доли. В таблице методов паритет риска и минимальная дисперсия почти всегда имеют меньшую просадку, чем ваш портфель, а максимум Sharpe по прошлому году нестабилен. Пресет «Всепогодный» показывает, как облигации и золото уменьшают просадку 2020 года.',
    applications: 'Контроль собственного инвестиционного портфеля, проверка диверсификации, выбор правила ребалансировки, оценка дивидендного дохода, обучение основам риск-менеджмента управляющих компаний.',
  },
  preview(ctx, w, h, color, fg) {
    const parts = [0.3, 0.2, 0.15, 0.12, 0.1, 0.08, 0.05], cx = w * 0.32, cy = h / 2, r = Math.min(w, h) * 0.36
    let a = -Math.PI / 2
    parts.forEach((p, i) => { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a, a + p * Math.PI * 2); ctx.closePath(); ctx.globalAlpha = 0.25 + 0.1 * i; ctx.fillStyle = i % 2 ? color : fg; ctx.fill(); a += p * Math.PI * 2 })
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath()
    for (let x = 0; x <= w * 0.4; x += 3) { const y = h * 0.75 - x * 0.9 - Math.sin(x * 0.15) * 6; x ? ctx.lineTo(w * 0.58 + x, y * 0.8 + h * 0.1) : ctx.moveTo(w * 0.58, y * 0.8 + h * 0.1) }
    ctx.stroke()
  },
})
