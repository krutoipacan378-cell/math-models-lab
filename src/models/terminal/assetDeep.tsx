/**
 * «Анализ актива» — углублённые блоки на реальных данных:
 * вывод «аргументы за и против», техническая сводка и осцилляторы, сезонность, конус волатильности,
 * эпизоды просадок, «что было после похожих ситуаций», отчёты и реакция цены, прогнозы, шорты и инсайдеры, сравнение с конкурентами.
 * Только факты из данных. Не является инвестиционной рекомендацией.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { REGISTRY, type RegistryAsset } from '../../lib/assets'
import { fmtDate, srcLine, type Series, type Fundamentals } from '../../lib/marketData'
import { techSummary, seasonality, volCone, drawdowns, eventStudy, earningsMoves, type SigRow } from '../../lib/deep'
import { divStats } from '../../lib/strategies'
import { MetricInfo, ML } from '../../components/MetricInfo'
import { Panel, Segmented, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'

const sgn = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : (v >= 0 ? '+' : '') + (v * 100).toFixed(d) + '%')
const pc = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : (v * 100).toFixed(d) + '%')
const toneOf = (v: number) => (!Number.isFinite(v) ? '' : v >= 0 ? 'text-good' : 'text-bad')
const big = (v?: number | null) => (v === undefined || v === null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1e12 ? '$' + (v / 1e12).toFixed(2) + ' трлн' : Math.abs(v) >= 1e9 ? '$' + (v / 1e9).toFixed(1) + ' млрд' : Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(1) + ' млн' : '$' + Math.round(v).toLocaleString('ru-RU'))
const n2 = (v?: number | null, d = 2) => (v === undefined || v === null || !Number.isFinite(v) ? '—' : v.toFixed(d))
const Src = ({ children }: { children: ReactNode }) => <div className="num mt-2 text-[10.5px] text-fg-3">Источник: {children}</div>
const Th = ({ children, r }: { children?: ReactNode; r?: boolean }) => <th className={`py-1 pr-3 font-medium ${r ? 'text-right' : 'text-left'}`}>{children}</th>
const tint = (v: number, scale = 0.15) => (!Number.isFinite(v) ? undefined : `color-mix(in srgb, ${v >= 0 ? 'var(--good)' : 'var(--bad)'} ${Math.min(55, (Math.abs(v) / scale) * 55).toFixed(0)}%, transparent)`)

export type Deep = ReturnType<typeof computeDeep>
export function computeDeep(s: Series, f?: Fundamentals) {
  return { tech: techSummary(s), seas: seasonality(s), cone: volCone(s), dds: drawdowns(s), ev: eventStudy(s), earn: f?.earningsHist?.length ? earningsMoves(s, f.earningsHist) : null }
}

/* ======================= ВЫВОД: аргументы за и против ======================= */
export type ConcInput = {
  a: RegistryAsset; s: Series; f?: Fundamentals; sectorMed: Record<string, number> | null; benchTicker: string; deep: Deep
  px: number; sma200: number; rsi: number; rs3m: number; fromHi: number; vol: number; sharpe: number; upside?: number; daysToEarn: number
  funding?: number; fng?: number
}
type Arg = { text: string; info: string; w: number }
export function buildArgs(x: ConcInput) {
  const pro: Arg[] = [], con: Arg[] = []
  const P = (text: string, info: string, w = 1) => pro.push({ text, info, w }), C = (text: string, info: string, w = 1) => con.push({ text, info, w })
  const { deep: D, f } = x
  // тренд и техника
  if (Number.isFinite(x.sma200)) (x.px > x.sma200 ? P : C)(`Цена ${x.px > x.sma200 ? 'выше' : 'ниже'} 200-дневной средней на ${Math.abs((x.px / x.sma200 - 1) * 100).toFixed(1)}% — долгосрочный тренд ${x.px > x.sma200 ? 'восходящий' : 'нисходящий'}.`, 'sma', 2)
  const T = D.tech
  if (T.score > 0.1) P(`Техническая сводка: «${T.label}» — ${T.t.buy} из ${T.t.buy + T.t.sell + T.t.neutral} индикаторов указывают вверх.`, 'techSum')
  else if (T.score < -0.1) C(`Техническая сводка: «${T.label}» — ${T.t.sell} из ${T.t.buy + T.t.sell + T.t.neutral} индикаторов указывают вниз.`, 'techSum')
  const A = T.series.A, L = x.s.c.length - 1
  if (A.adx[L] > 25) (A.pdi[L] > A.mdi[L] ? P : C)(`ADX ${A.adx[L].toFixed(0)} — сильный тренд ${A.pdi[L] > A.mdi[L] ? 'вверх' : 'вниз'}.`, 'adx')
  if (x.rsi > 70) C(`RSI ${x.rsi.toFixed(0)} — перекупленность: после резкого роста часто бывает пауза или откат.`, 'rsi')
  if (x.rsi < 30) P(`RSI ${x.rsi.toFixed(0)} — перепроданность: после резкого падения часто бывает отскок.`, 'rsi')
  if (T.obvConfirm === false) C(`Объём не подтверждает движение цены за 3 месяца (OBV ${T.obvTrend > 0 ? 'растёт' : 'падает'}, цена ${T.pxTrend > 0 ? 'растёт' : 'падает'}) — дивергенция.`, 'obv')
  else if (T.obvConfirm && T.pxTrend > 0) P('Рост цены за 3 месяца подтверждается объёмом (OBV растёт).', 'obv')
  if (Number.isFinite(x.rs3m)) { if (x.rs3m > 0.05) P(`За 3 месяца обгоняет ${x.benchTicker} на ${(x.rs3m * 100).toFixed(1)} п.п.`, 'rs'); else if (x.rs3m < -0.05) C(`За 3 месяца отстаёт от ${x.benchTicker} на ${(-x.rs3m * 100).toFixed(1)} п.п.`, 'rs') }
  if (x.fromHi < -0.3) C(`Цена на ${(-x.fromHi * 100).toFixed(0)}% ниже годового максимума — глубокая коррекция.`, 'hi52')
  else if (x.fromHi > -0.05) P('Цена в пределах 5% от годового максимума — сильный актив.', 'hi52')
  // риск
  const c20 = D.cone.find((c) => c.w === 20)
  if (c20 && c20.pct > 0.85) C(`Волатильность за 20 дней (${pc(c20.now)}) выше, чем в ${(c20.pct * 100).toFixed(0)}% случаев за историю — повышенный риск.`, 'volcone')
  else if (c20 && c20.pct < 0.2) P(`Волатильность за 20 дней (${pc(c20.now)}) у исторического минимума — спокойный рынок (но затишье не вечно).`, 'volcone')
  if (Number.isFinite(x.sharpe)) { if (x.sharpe > 1) P(`Sharpe ${x.sharpe.toFixed(2)} за выбранный период — доходность хорошо оплачивала риск.`, 'sharpe'); else if (x.sharpe < 0) C(`Sharpe ${x.sharpe.toFixed(2)} — за выбранный период доходность ниже безрисковой ставки.`, 'sharpe') }
  // «что было после похожих ситуаций»
  const base20 = D.ev.base.find((b) => b.d === 20)!
  for (const e of D.ev.rows.filter((r) => r.now && r.n >= 5)) {
    const h = e.h.find((q) => q.d === 20)!; if (!Number.isFinite(h.win)) continue
    const diff = h.win - base20.win
    const txt = `Сейчас: «${e.name}». Исторически (${e.n} случаев) через 20 дней цена была выше в ${pc(h.win)} случаев (обычно ${pc(base20.win)}), в среднем ${sgn(h.avg)}.`
    if (diff > 0.08) P(txt, 'events'); else if (diff < -0.08) C(txt, 'events')
  }
  // сезонность
  const m = D.seas.months[D.seas.cur]
  if (m.n >= 5) { if (m.pos >= 0.7) P(`Сезонность: ${m.full} был положительным в ${pc(m.pos)} лет (${m.n} лет, в среднем ${sgn(m.avg)}).`, 'season'); else if (m.pos <= 0.35) C(`Сезонность: ${m.full} был положительным лишь в ${pc(m.pos)} лет (${m.n} лет, в среднем ${sgn(m.avg)}).`, 'season') }
  // фундаментал (акции)
  if (x.a.group === 'stock' && f) {
    const rel = (k: keyof Fundamentals, name: string, info: string) => {
      const v = f[k] as number, med = x.sectorMed?.[k as string] ?? NaN
      if (!(v > 0) || !(med > 0)) return
      const r = v / med
      if (r > 1.4) C(`${name} ${v.toFixed(1)} — на ${((r - 1) * 100).toFixed(0)}% дороже медианы сектора (${med.toFixed(1)}).`, info)
      else if (r < 0.75) P(`${name} ${v.toFixed(1)} — на ${((1 - r) * 100).toFixed(0)}% дешевле медианы сектора (${med.toFixed(1)}).`, info)
    }
    rel('forwardPE', 'Forward P/E', 'fpe'); rel('priceToSalesTrailing12Months', 'P/S', 'ps')
    if (f.revenueGrowth !== undefined) { if (f.revenueGrowth > 0.15) P(`Выручка растёт на ${pc(f.revenueGrowth)} год к году.`, 'revg', 2); else if (f.revenueGrowth < 0) C(`Выручка падает: ${sgn(f.revenueGrowth)} год к году.`, 'revg', 2) }
    if (f.profitMargins !== undefined) { if (f.profitMargins > 0.2) P(`Высокая чистая маржа ${pc(f.profitMargins)}.`, 'margin'); else if (f.profitMargins < 0) C(`Компания убыточна: чистая маржа ${pc(f.profitMargins)}.`, 'margin') }
    if (f.debtToEquity !== undefined && f.debtToEquity > 200) C(`Высокая долговая нагрузка: долг/капитал ${f.debtToEquity.toFixed(0)}%.`, 'de')
    if (f.freeCashflow !== undefined && f.freeCashflow < 0) C(`Отрицательный свободный денежный поток (${big(f.freeCashflow)}).`, 'fcf')
    const e = D.earn
    if (e && e.n >= 6) { if (e.beatRate >= 0.75) P(`Превышала прогноз по EPS в ${pc(e.beatRate)} из ${e.n} последних отчётов.`, 'beatRate'); else if (e.beatRate < 0.5) C(`Превышала прогноз по EPS лишь в ${pc(e.beatRate)} из ${e.n} последних отчётов.`, 'beatRate') }
    const g = f.epsEst?.['+1y']?.growth
    if (g !== undefined && g !== null) { if (g > 0.15) P(`Аналитики ждут роста EPS на ${pc(g)} в следующем году.`, 'estimates'); else if (g < 0) C(`Аналитики ждут снижения EPS на ${pc(-g)} в следующем году.`, 'estimates') }
    if (x.upside !== undefined && Number.isFinite(x.upside)) { if (x.upside > 0.15) P(`Средняя целевая цена аналитиков на ${pc(x.upside)} выше текущей.`, 'upside'); else if (x.upside < 0) C(`Цена уже выше средней целевой цены аналитиков (${sgn(x.upside)}).`, 'upside') }
    if (f.shortPercentOfFloat !== undefined && f.shortPercentOfFloat > 0.1) C(`Высокий шорт: ${pc(f.shortPercentOfFloat, 1)} акций в обращении проданы в короткую.`, 'short')
    const dv = divStats(x.s)
    if (dv) {
      if (dv.streak >= 5) P(`Дивиденд растёт ${dv.streak} лет подряд (в среднем ${sgn(dv.cagr5)} в год за 5 лет).`, 'divStreak')
      if (dv.pct > 0.8) P(`Дивидендная доходность ${pc(dv.yNow, 2)} — выше, чем в ${pc(dv.pct)} дней за 5 лет (средняя ${pc(dv.avg5, 2)}).`, 'divPct')
      if (dv.cuts.length && dv.cuts[dv.cuts.length - 1] >= +x.s.last.slice(0, 4) - 3) C(`Дивиденд снижали в ${dv.cuts[dv.cuts.length - 1]} г.`, 'divHist')
      if ((f.payoutRatio ?? 0) > 0.9) C(`На дивиденды уходит ${pc(f.payoutRatio)} прибыли — мало запаса для роста выплат.`, 'payout')
    }
    const ins = insiderSum(f)
    if (ins && ins.buyV > 0 && ins.buyV > ins.saleV * 0.2) P(`Инсайдеры покупали акции за 12 мес. на ${big(ins.buyV)}.`, 'insiders')
    if (x.daysToEarn >= 0 && x.daysToEarn <= 14) C(`Отчёт через ${x.daysToEarn} дн.: средний ход цены в день отчёта ±${pc(D.earn?.avgAbs ?? NaN, 1)} — повышенная неопределённость.`, 'earnMove')
  }
  // крипта
  if (x.funding !== undefined && x.funding > 0.0005) C(`Высокий funding ${(x.funding * 100).toFixed(3)}% за 8 ч — рынок перегружен длинными позициями с плечом.`, 'funding')
  if (x.fng !== undefined) { if (x.fng >= 75) C(`Индекс страха и жадности ${x.fng} — «крайняя жадность».`, 'fng'); else if (x.fng <= 25) P(`Индекс страха и жадности ${x.fng} — «крайний страх»: исторически часто зона накопления.`, 'fng') }
  return { pro, con }
}

export function Conclusion({ x }: { x: ConcInput }) {
  const { pro, con } = useMemo(() => buildArgs(x), [x])
  const wp = pro.reduce((s, a) => s + a.w, 0), wc = con.reduce((s, a) => s + a.w, 0), share = wp + wc ? wp / (wp + wc) : 0.5
  const List = ({ items, tone }: { items: Arg[]; tone: 'good' | 'bad' }) => (
    <ul className="space-y-1.5 text-[12.5px] leading-snug">
      {items.length ? items.map((a, i) => <li key={i} className="flex gap-2"><span className={tone === 'good' ? 'text-good' : 'text-bad'}>{tone === 'good' ? '＋' : '−'}</span><span>{a.text}<MetricInfo k={a.info} /></span></li>) : <li className="text-fg-3">нет выраженных аргументов</li>}
    </ul>
  )
  return (
    <Panel title={<span>Вывод по данным: аргументы за и против<MetricInfo k="pros" /></span>}>
      <div className="mb-3">
        <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2"><div style={{ width: `${share * 100}%`, background: 'var(--good)' }} /><div style={{ width: `${(1 - share) * 100}%`, background: 'var(--bad)' }} /></div>
        <div className="num mt-1 flex justify-between text-[11px] text-fg-3"><span>за: {pro.length} (вес {wp})</span><span>против: {con.length} (вес {wc})</span></div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div><div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-good">Аргументы за</div><List items={pro} tone="good" /></div>
        <div><div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-bad">Аргументы против</div><List items={con} tone="bad" /></div>
      </div>
      <div className="mt-3 text-[11px] text-fg-3">Список собран автоматически из цен, фундаментала и статистики ниже; вес 2 — у тренда и роста выручки. Это факты о прошлом и текущем состоянии, а не прогноз. Не является инвестиционной рекомендацией.</div>
    </Panel>
  )
}

/* ======================= техническая сводка и осцилляторы ======================= */
function Gauge({ score, label }: { score: number; label: string }) {
  const pos = (score + 1) / 2
  return (
    <div>
      <div className="relative flex h-3 gap-[2px]">
        {['var(--bad)', 'color-mix(in srgb, var(--bad) 50%, var(--fg-3))', 'var(--fg-3)', 'color-mix(in srgb, var(--good) 50%, var(--fg-3))', 'var(--good)'].map((c, i) => <div key={i} className="flex-1 first:rounded-l-full last:rounded-r-full" style={{ background: c, opacity: 0.75 }} />)}
        <div className="absolute -top-1 h-5 w-1.5 -translate-x-1/2 rounded bg-fg" style={{ left: `${pos * 100}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] uppercase tracking-[0.08em] text-fg-3"><span>снижение</span><span>нейтрально</span><span>рост</span></div>
      <div className={`mt-1 text-center text-[18px] font-semibold ${score > 0.1 ? 'text-good' : score < -0.1 ? 'text-bad' : ''}`}>{label}</div>
    </div>
  )
}
const VoteCell = ({ v }: { v: number }) => <span className={v > 0 ? 'text-good' : v < 0 ? 'text-bad' : 'text-fg-3'}>{v > 0 ? '▲ рост' : v < 0 ? '▼ снижение' : '• нейтр.'}</span>
function SigTable({ rows }: { rows: SigRow[] }) {
  return (
    <table className="w-full text-[12px]"><thead className="text-[10px] uppercase tracking-[0.08em] text-fg-3"><tr><Th>Индикатор</Th><Th r>Значение</Th><Th>Сигнал</Th><Th>Пояснение</Th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.name} className="border-t border-line"><td className="py-1">{r.name}<MetricInfo k={r.info} /></td><td className="num whitespace-nowrap py-1 pr-3 text-right">{r.value}</td><td className="whitespace-nowrap py-1 pr-3"><VoteCell v={r.vote} /></td><td className="py-1 text-fg-3">{r.note}</td></tr>)}</tbody></table>
  )
}
const OSC = [{ value: 'stoch', label: 'Стохастик' }, { value: 'adx', label: 'ADX' }, { value: 'cci', label: 'CCI' }, { value: 'willr', label: '%R' }, { value: 'mfi', label: 'MFI' }, { value: 'obv', label: 'OBV' }]
export function TechSummaryPanel({ s, d }: { s: Series; d: Deep }) {
  const T = d.tech
  const [osc, setOsc] = useState('stoch')
  const N = Math.min(252, s.c.length), off = s.c.length - N
  const data = useMemo(() => Array.from({ length: N }, (_, k) => {
    const i = off + k, S = T.series
    return { i: k, k: S.st.k[i], d: S.st.d[i], adx: S.A.adx[i], pdi: S.A.pdi[i], mdi: S.A.mdi[i], cci: S.C[i], willr: S.W[i], mfi: S.F?.[i] ?? NaN, obv: S.ob ? S.ob[i] / 1e6 : NaN }
  }), [T, N, off])
  const cfg: Record<string, { series: { key: string; name: string; color: string; width?: number; dash?: boolean }[]; refY: { v: number; label: string }[]; yDomain?: [number, number]; info: string }> = {
    stoch: { series: [{ key: 'k', name: '%K', color: 'var(--s1)', width: 1.5 }, { key: 'd', name: '%D', color: 'var(--s3)', dash: true }], refY: [{ v: 80, label: '80' }, { v: 20, label: '20' }], yDomain: [0, 100], info: 'stoch' },
    adx: { series: [{ key: 'adx', name: 'ADX', color: 'var(--accent)', width: 2 }, { key: 'pdi', name: '+DI', color: 'var(--good)' }, { key: 'mdi', name: '−DI', color: 'var(--bad)' }], refY: [{ v: 25, label: '25' }, { v: 20, label: '20' }], info: 'adx' },
    cci: { series: [{ key: 'cci', name: 'CCI', color: 'var(--s1)', width: 1.5 }], refY: [{ v: 100, label: '+100' }, { v: -100, label: '−100' }], info: 'cci' },
    willr: { series: [{ key: 'willr', name: '%R', color: 'var(--s1)', width: 1.5 }], refY: [{ v: -20, label: '−20' }, { v: -80, label: '−80' }], yDomain: [-100, 0], info: 'willr' },
    mfi: { series: [{ key: 'mfi', name: 'MFI', color: 'var(--s1)', width: 1.5 }], refY: [{ v: 80, label: '80' }, { v: 20, label: '20' }], yDomain: [0, 100], info: 'mfi' },
    obv: { series: [{ key: 'obv', name: 'OBV, млн', color: 'var(--s1)', width: 1.5 }], refY: [], info: 'obv' },
  }
  const c = cfg[osc], noVol = (osc === 'mfi' || osc === 'obv') && s.closeOnly
  return (
    <Panel title={<span>Техническая сводка · {T.osc.length + T.ma.length} индикаторов<MetricInfo k="techSum" /></span>}>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]">
        <div className="space-y-4">
          <Gauge score={T.score} label={T.label} />
          <div className="grid grid-cols-3 gap-2 text-center">
            {[['Осцилляторы', T.tOsc], ['Средние', T.tMa], ['Итого', T.t]].map(([n, t]) => { const q = t as typeof T.t; return (
              <div key={n as string} className="rounded-[6px] border border-line px-2 py-2"><div className="text-[10px] uppercase tracking-[0.08em] text-fg-3">{n as string}</div>
                <div className="num mt-1 flex justify-center gap-2 whitespace-nowrap text-[13px]"><span className="text-good">▲{q.buy}</span><span className="text-fg-3">•{q.neutral}</span><span className="text-bad">▼{q.sell}</span></div></div>) })}
          </div>
          <div className="text-[12px]">Объём (OBV) за 3 месяца<MetricInfo k="obv" />: {T.obvConfirm === null ? <span className="text-fg-3">нет данных об объёме</span> : T.obvConfirm ? <span className="text-good">подтверждает движение цены</span> : <span className="text-bad">не подтверждает (дивергенция)</span>}</div>
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2"><Segmented value={osc} onChange={setOsc} options={OSC} /><MetricInfo k={c.info} /></div>
            {noVol ? <div className="py-10 text-center text-[12px] text-fg-3">нет данных об объёме для этого актива</div> :
              <LineChartBox data={data} x="i" height={200} xFmt={(v) => fmtDate(s.t[off + Math.round(v)] ?? '')} series={c.series} refY={c.refY} yDomain={c.yDomain} />}
          </div>
        </div>
        <div className="space-y-3 overflow-x-auto">
          <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-3">Осцилляторы</div>
          <SigTable rows={T.osc} />
          <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-3">Скользящие средние (цена выше — ▲)</div>
          <SigTable rows={T.ma} />
        </div>
      </div>
      <Src>{srcLine(s)} · правила голосования — в справке ⓘ</Src>
    </Panel>
  )
}

/* ======================= сезонность ======================= */
export function SeasonPanel({ s, d }: { s: Series; d: Deep }) {
  const S = d.seas, yrs = Object.keys(S.years).map(Number).sort((a, b) => b - a).slice(0, 10)
  const bars = S.months.map((m, i) => ({ m: m.m, avg: Number.isFinite(m.avg) ? +(m.avg * 100).toFixed(2) : 0, cur: i === S.cur }))
  return (
    <Panel title={<span>Сезонность · средняя доходность по месяцам и дням недели<MetricInfo k="season" /></span>}>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div>
          <div style={{ height: 210 }}>
            <ResponsiveContainer>
              <BarChart data={bars} margin={{ top: 6, right: 8, bottom: 0, left: -10 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="m" interval={0} stroke="var(--line)" tick={{ fill: "var(--fg-3)", fontSize: 9.5 }} tickLine={false} />
                <YAxis stroke="var(--line)" tick={{ fill: 'var(--fg-3)', fontSize: 10 }} tickLine={false} tickFormatter={(v) => v + '%'} />
                <Tooltip cursor={{ fill: 'color-mix(in srgb, var(--fg) 6%, transparent)' }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', fontSize: 11 }} formatter={(v: any) => [v + '%', 'средняя']} />
                <Bar dataKey="avg" radius={[3, 3, 0, 0]}>{bars.map((b, i) => <Cell key={i} fill={b.avg >= 0 ? 'var(--good)' : 'var(--bad)'} fillOpacity={b.cur ? 1 : 0.6} stroke={b.cur ? 'var(--fg)' : 'none'} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 text-[11px] text-fg-3">Текущий месяц обведён. Незакрытый месяц в статистику не входит.</div>
          <div className="mt-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-3">День недели<MetricInfo k="dow" /></div>
          <table className="mt-1 w-full text-[12px]"><thead className="text-[10px] uppercase text-fg-3"><tr><Th>День</Th><Th r>Средняя</Th><Th r>Дней в плюс</Th><Th r>Наблюдений</Th></tr></thead>
            <tbody>{S.days.map((x) => <tr key={x.d} className="border-t border-line"><td className="py-1">{x.d}</td><td className={`num py-1 pr-3 text-right ${toneOf(x.avg)}`}>{sgn(x.avg, 2)}</td><td className="num py-1 pr-3 text-right">{pc(x.pos)}</td><td className="num py-1 pr-3 text-right text-fg-3">{x.n}</td></tr>)}</tbody></table>
        </div>
        <div className="overflow-x-auto">
          <table className="num w-full text-[11px]">
            <thead className="text-[10px] text-fg-3"><tr><th className="py-1 pr-2 text-left">Год</th>{S.MONTHS.map((m, i) => <th key={m} className={`px-0.5 py-1 text-center font-medium ${i === S.cur ? 'text-fg' : ''}`}>{m}</th>)}</tr></thead>
            <tbody>
              {yrs.map((y) => <tr key={y}><td className="py-0.5 pr-2 text-fg-3">{y}</td>{S.years[y].map((r, i) => <td key={i} className="px-0.5 py-0.5 text-center" style={{ background: r === null ? undefined : tint(r) }}>{r === null ? '' : (r * 100).toFixed(0)}</td>)}</tr>)}
              <tr className="border-t border-line"><td className="py-1 pr-2 text-fg-3">средн.</td>{S.months.map((m, i) => <td key={i} className={`py-1 text-center ${toneOf(m.avg)}`}>{Number.isFinite(m.avg) ? (m.avg * 100).toFixed(1) : '—'}</td>)}</tr>
              <tr><td className="py-1 pr-2 text-fg-3">в плюс</td>{S.months.map((m, i) => <td key={i} className="py-1 text-center">{Number.isFinite(m.pos) ? (m.pos * 100).toFixed(0) + '%' : '—'}</td>)}</tr>
              <tr><td className="py-1 pr-2 text-fg-3">лет</td>{S.months.map((m, i) => <td key={i} className="py-1 text-center text-fg-3">{m.n}</td>)}</tr>
            </tbody>
          </table>
          <div className="mt-1 text-[11px] text-fg-3">Доходность месяца в %, по закрытиям последнего торгового дня. Последние 10 лет в таблице, средние — за всю историю.</div>
        </div>
      </div>
      <Src>{srcLine(s)}</Src>
    </Panel>
  )
}

/* ======================= конус волатильности и просадки ======================= */
export function VolConePanel({ s, d }: { s: Series; d: Deep }) {
  const cone = d.cone
  const c20 = cone.find((c) => c.w === 20)
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel title={<span>Конус волатильности<MetricInfo k="volcone" /></span>}>
        {cone.length < 2 ? <div className="py-10 text-center text-[12px] text-fg-3">мало истории для конуса</div> : <>
          <LineChartBox data={cone.map((c) => ({ w: c.w, max: c.max * 100, p75: c.p75 * 100, med: c.med * 100, p25: c.p25 * 100, min: c.min * 100, now: c.now * 100 }))} x="w" height={210} xLabel="окно, торговых дней"
            series={[{ key: 'max', name: 'максимум', color: 'var(--s1)', dash: true }, { key: 'p75', name: '75%', color: 'var(--s1)' }, { key: 'med', name: 'медиана', color: 'var(--fg-3)' }, { key: 'p25', name: '25%', color: 'var(--s1)' }, { key: 'min', name: 'минимум', color: 'var(--s1)', dash: true }, { key: 'now', name: 'сейчас', color: 'var(--accent)', width: 2.5, dot: true }]} />
          <div className="mt-2 text-[12px]">Годовая волатильность в %. {c20 && <>Сейчас за 20 дней — <b>{pc(c20.now, 1)}</b>: выше, чем в <b>{pc(c20.pct)}</b> исторических случаев ({c20.pct > 0.8 ? 'необычно высокая' : c20.pct < 0.2 ? 'необычно низкая' : 'в обычном диапазоне'}).</>}</div>
        </>}
      </Panel>
      <Panel title={<span>Крупнейшие просадки за историю данных<MetricInfo k="ddEp" /></span>}>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px] [&_td]:whitespace-nowrap"><thead className="text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><Th>Пик</Th><Th>Дно</Th><Th r>Глубина</Th><Th r>Падение</Th><Th>Восстановление</Th></tr></thead>
            <tbody>{d.dds.map((x, i) => <tr key={i} className="border-t border-line"><td className="num py-1 pr-3">{fmtDate(x.from)}</td><td className="num py-1 pr-3">{fmtDate(x.bottom)}</td><td className="num py-1 pr-3 text-right text-bad">{sgn(x.depth)}</td><td className="num py-1 pr-3 text-right">{x.fall} дн.</td><td className="num py-1">{x.ongoing ? <span className="text-bad">ещё не восстановилась</span> : `${x.recover} дн. · ${fmtDate(x.to!)}`}</td></tr>)}</tbody></table>
        </div>
        <div className="mt-2 text-[11px] text-fg-3">Дни — торговые ({Math.round(d.dds[0]?.ppy ?? 252)} в году). Восстановление — возврат к прежнему пику по закрытию.</div>
      </Panel>
    </div>
  )
}

/* ======================= что было после похожих ситуаций ======================= */
export function EventPanel({ s, d }: { s: Series; d: Deep }) {
  const E = d.ev
  return (
    <Panel title={<span>Что было после похожих ситуаций · история этого актива<MetricInfo k="events" /></span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px] [&_td]:whitespace-nowrap">
          <thead className="text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><Th>Событие</Th><Th r>Случаев</Th>{E.horizons.map((h) => <Th key={h} r>{h} дн.: в плюс / средн.</Th>)}</tr></thead>
          <tbody>
            {E.rows.map((r) => <tr key={r.key} className={`border-t border-line ${r.now ? 'bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : ''}`}>
              <td className="py-1.5 pr-3">{r.name}<MetricInfo k={r.info} />{r.now && <span className="ml-1.5 rounded bg-accent px-1.5 py-0.5 text-[9.5px] font-semibold uppercase text-[var(--accent-fg,#fff)]">сейчас</span>}</td>
              <td className="num py-1.5 pr-3 text-right">{r.n}</td>
              {r.h.map((h, k) => { const b = E.base[k]; return <td key={h.d} className="num py-1.5 pr-3 text-right">{r.n < 3 || !Number.isFinite(h.win) ? <span className="text-fg-3">—</span> : <><span className={toneOf(h.win - b.win)}>{pc(h.win)}</span> / <span className={toneOf(h.avg)}>{sgn(h.avg)}</span></>}</td> })}
            </tr>)}
            <tr className="border-t-2 border-line text-fg-3"><td className="py-1.5 pr-3">Любой день (база для сравнения)</td><td className="num py-1.5 pr-3 text-right">{s.c.length}</td>{E.base.map((b) => <td key={b.d} className="num py-1.5 pr-3 text-right">{pc(b.win)} / {sgn(b.avg)}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-[11px] text-fg-3">Для каждого события берётся первый день, когда условие выполнилось (повтор засчитывается не раньше чем через 10 дней), и считается изменение цены через 5, 20 и 60 торговых дней. Доля «в плюс» зелёная, если выше базы. «Сейчас» — условие выполняется сегодня или выполнилось за последние дни. Мало случаев — слабая статистика.</div>
      <Src>{srcLine(s)}</Src>
    </Panel>
  )
}

/* ======================= отчёты, прогнозы, владельцы ======================= */
const EST_LBL: Record<string, string> = { '0q': 'Текущий квартал', '+1q': 'Следующий квартал', '0y': 'Текущий фин. год', '+1y': 'Следующий фин. год' }
function insiderSum(f: Fundamentals) {
  if (!f.insiders?.length) return null
  const lastD = f.insiders.map((x) => x.date ?? '').sort().pop() ?? '', y = +lastD.slice(0, 4), from = `${y - 1}${lastD.slice(4)}`
  const rec = f.insiders.filter((x) => (x.date ?? '') >= from)
  const sum = (k: 'sale' | 'buy') => rec.filter((x) => x.kind === k).reduce((s, x) => s + (x.value ?? 0), 0)
  return { saleV: sum('sale'), buyV: sum('buy'), saleN: rec.filter((x) => x.kind === 'sale').length, buyN: rec.filter((x) => x.kind === 'buy').length, from }
}
export function EarningsPanel({ s, f, d }: { s: Series; f?: Fundamentals; d: Deep }) {
  if (!f) return null
  const E = d.earn, Q = f.quarters
  const qrows = Q ? Q.date.map((dt, i) => ({ dt, rev: Q.revenue[i], ni: Q.netIncome[i], gm: Q.grossProfit[i] !== null && Q.revenue[i] ? Q.grossProfit[i]! / Q.revenue[i]! : NaN, om: Q.operatingIncome[i] !== null && Q.revenue[i] ? Q.operatingIncome[i]! / Q.revenue[i]! : NaN, nm: Q.netIncome[i] !== null && Q.revenue[i] ? Q.netIncome[i]! / Q.revenue[i]! : NaN, qq: i > 0 && Q.revenue[i] && Q.revenue[i - 1] ? Q.revenue[i]! / Q.revenue[i - 1]! - 1 : NaN })) : []
  const bars = qrows.map((r) => ({ q: fmtDate(r.dt).replace(/^\d+ /, ''), rev: r.rev ? +(r.rev / 1e9).toFixed(2) : 0, ni: r.ni ? +(r.ni / 1e9).toFixed(2) : 0 }))
  const nextE = f.earningsHist?.find((x) => x.act === null || x.act === undefined)
  return (
    <>
      <Panel title={<span>Отчётность: выручка, прибыль, маржа по кварталам<MetricInfo k="quarters" /></span>}>
        {!qrows.length ? <div className="text-[12px] text-fg-3">нет данных о квартальной отчётности</div> :
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <div>
              <div style={{ height: 210 }}><ResponsiveContainer>
                <BarChart data={bars} margin={{ top: 6, right: 8, bottom: 0, left: -6 }} barGap={2}>
                  <CartesianGrid stroke="var(--line)" vertical={false} />
                  <XAxis dataKey="q" stroke="var(--line)" tick={{ fill: 'var(--fg-3)', fontSize: 10 }} tickLine={false} />
                  <YAxis stroke="var(--line)" tick={{ fill: 'var(--fg-3)', fontSize: 10 }} tickLine={false} tickFormatter={(v) => '$' + v} />
                  <Tooltip cursor={{ fill: 'color-mix(in srgb, var(--fg) 6%, transparent)' }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', fontSize: 11 }} formatter={(v: any, n: any) => ['$' + v + ' млрд', n === 'rev' ? 'выручка' : 'чистая прибыль']} />
                  <Bar dataKey="rev" fill="var(--s1)" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="ni" radius={[3, 3, 0, 0]}>{bars.map((b, i) => <Cell key={i} fill={b.ni >= 0 ? 'var(--good)' : 'var(--bad)'} />)}</Bar>
                </BarChart>
              </ResponsiveContainer></div>
              <div className="mt-1 flex gap-4 text-[11px] text-fg-3"><span><span className="inline-block h-2 w-2 rounded-sm" style={{ background: 'var(--s1)' }} /> выручка, $ млрд</span><span><span className="inline-block h-2 w-2 rounded-sm bg-good" /> чистая прибыль</span></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px] [&_td]:whitespace-nowrap"><thead className="text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><Th>Квартал до</Th><Th r>Выручка</Th><Th r>кв/кв</Th><Th r>Валовая</Th><Th r>Операц.</Th><Th r>Чистая</Th></tr></thead>
                <tbody>{qrows.map((r) => <tr key={r.dt} className="border-t border-line num"><td className="py-1 pr-3">{fmtDate(r.dt)}</td><td className="py-1 pr-3 text-right">{big(r.rev)}</td><td className={`py-1 pr-3 text-right ${toneOf(r.qq)}`}>{sgn(r.qq)}</td><td className="py-1 pr-3 text-right">{pc(r.gm, 1)}</td><td className="py-1 pr-3 text-right">{pc(r.om, 1)}</td><td className={`py-1 pr-3 text-right ${toneOf(r.nm)}`}>{pc(r.nm, 1)}</td></tr>)}</tbody></table>
              <div className="mt-1 text-[11px] text-fg-3">Маржа = прибыль соответствующего уровня / выручка<MetricInfo k="margin" />. Даты — конец фискального квартала.</div>
            </div>
          </div>}
        <Src>{f.source} · обновлено {fmtDate(f.updated)}</Src>
      </Panel>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Panel title={<span>Сюрпризы по прибыли и реакция цены на отчёт<MetricInfo k="earnMove" /></span>}>
          {!E || !E.n ? <div className="text-[12px] text-fg-3">нет истории отчётов</div> : <>
            <StatsCard cols={4} items={[
              { label: <ML k="beatRate">Лучше прогноза</ML>, value: pc(E.beatRate), tone: E.beatRate >= 0.7 ? 'good' : E.beatRate < 0.5 ? 'bad' : undefined, hint: `${E.n} отчётов` },
              { label: <ML k="earnMove">Средний ход</ML>, value: '±' + pc(E.avgAbs, 1), hint: 'за день после отчёта' },
              { label: <ML k="earnMove">Максимум</ML>, value: '±' + pc(E.maxAbs, 1) },
              { label: <ML k="beatRate">Рост после «лучше»</ML>, value: pc(E.upAfterBeat), hint: 'доля случаев' },
            ]} />
            <div className="mt-3 max-h-[300px] overflow-auto">
              <table className="w-full text-[12px] [&_td]:whitespace-nowrap"><thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><Th>Дата</Th><Th>Время</Th><Th r>Прогноз EPS</Th><Th r>Факт</Th><Th r>Сюрприз</Th><Th r>Цена за день</Th></tr></thead>
                <tbody>{E.rows.slice().reverse().map((r) => <tr key={r.date} className="border-t border-line num"><td className="py-1 pr-3">{fmtDate(r.date)}</td><td className="py-1 pr-3 text-fg-3">{r.amc ? 'после закр.' : 'до откр.'}</td><td className="py-1 pr-3 text-right">{n2(r.est)}</td><td className="py-1 pr-3 text-right">{n2(r.act)}</td><td className={`py-1 pr-3 text-right ${toneOf(r.surprise ?? NaN)}`}>{r.surprise === null || r.surprise === undefined ? '—' : (r.surprise >= 0 ? '+' : '') + r.surprise.toFixed(1) + '%'}</td><td className={`py-1 pr-3 text-right ${toneOf(r.move)}`}>{sgn(r.move)}</td></tr>)}</tbody></table>
            </div>
            <div className="mt-2 text-[11px] text-fg-3">Реакция: отчёт после закрытия — от закрытия дня отчёта до закрытия следующего дня; до открытия — от закрытия предыдущего дня до закрытия дня отчёта.{nextE && <> Следующий отчёт: <b>{fmtDate(nextE.date)}</b>{nextE.est ? `, прогноз EPS ${n2(nextE.est)}` : ''}.</>}</div>
          </>}
        </Panel>
        <Panel title={<span>Прогнозы аналитиков на прибыль и выручку<MetricInfo k="estimates" /></span>}>
          {!f.epsEst && !f.revEst ? <div className="text-[12px] text-fg-3">нет данных</div> :
            <div className="overflow-x-auto"><table className="w-full text-[12px]"><thead className="text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><Th>Период</Th><Th r>EPS (мин–макс)</Th><Th r>Рост EPS</Th><Th r>Выручка</Th><Th r>Рост выручки</Th></tr></thead>
              <tbody>{Object.keys(EST_LBL).map((k) => { const e = f.epsEst?.[k], r = f.revEst?.[k]; return (
                <tr key={k} className="border-t border-line num"><td className="py-1.5 pr-3 font-sans">{EST_LBL[k]}<div className="text-[10px] text-fg-3">аналитиков: {e?.numberOfAnalysts ?? r?.numberOfAnalysts ?? '—'}</div></td>
                  <td className="py-1.5 pr-3 text-right">{n2(e?.avg)}<div className="text-[10px] text-fg-3">{n2(e?.low)} – {n2(e?.high)}</div></td>
                  <td className={`py-1.5 pr-3 text-right ${toneOf(e?.growth ?? NaN)}`}>{sgn(e?.growth, 0)}</td>
                  <td className="py-1.5 pr-3 text-right">{big(r?.avg)}</td>
                  <td className={`py-1.5 pr-3 text-right ${toneOf(r?.growth ?? NaN)}`}>{sgn(r?.growth, 0)}</td></tr>) })}</tbody></table>
              <div className="mt-2 text-[11px] text-fg-3">Рост — к тому же периоду год назад. EPS за 12 мес.: <b>{n2(f.trailingEps)}</b>, прогноз на 12 мес. вперёд: <b>{n2(f.forwardEps)}</b>.</div></div>}
        </Panel>
      </div>
      <OwnersPanel f={f} />
    </>
  )
}

function OwnersPanel({ f }: { f: Fundamentals }) {
  const ins = insiderSum(f)
  const shChg = f.sharesShort && f.sharesShortPriorMonth ? f.sharesShort / f.sharesShortPriorMonth - 1 : NaN
  return (
    <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <Panel title={<span>Короткие позиции и владельцы<MetricInfo k="short" /></span>}>
        <StatsCard cols={2} items={[
          { label: <ML k="short">Шорт, % акций в обращении</ML>, value: pc(f.shortPercentOfFloat, 2), tone: (f.shortPercentOfFloat ?? 0) > 0.1 ? 'bad' : undefined, hint: Number.isFinite(shChg) ? `за месяц ${sgn(shChg)}` : '' },
          { label: <ML k="short">Дней на закрытие шорта</ML>, value: n2(f.shortRatio, 1), hint: 'short ratio' },
          { label: <ML k="owners">У инсайдеров</ML>, value: pc(f.heldPercentInsiders, 1) },
          { label: <ML k="owners">У институционалов</ML>, value: pc(f.heldPercentInstitutions, 1) },
          { label: <ML k="liq">Текущая ликвидность</ML>, value: n2(f.currentRatio), hint: `быстрая ${n2(f.quickRatio)}` },
          { label: <ML k="roa">ROA</ML>, value: pc(f.returnOnAssets, 1), hint: `ROE ${pc(f.returnOnEquity, 1)}` },
        ]} />
      </Panel>
      <Panel title={<span>Сделки инсайдеров<MetricInfo k="insiders" /></span>}>
        {!ins ? <div className="text-[12px] text-fg-3">нет данных о сделках инсайдеров</div> : <>
          <div className="num mb-2 text-[12.5px]">За 12 мес. (с {fmtDate(ins.from)}): продажи <b className="text-bad">{big(ins.saleV)}</b> ({ins.saleN}) · покупки <b className="text-good">{big(ins.buyV)}</b> ({ins.buyN})</div>
          <div className="max-h-[220px] overflow-auto">
            <table className="w-full text-[11.5px] [&_td]:whitespace-nowrap"><thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><Th>Дата</Th><Th>Кто</Th><Th>Сделка</Th><Th r>Акций</Th><Th r>Сумма</Th></tr></thead>
              <tbody>{f.insiders!.slice(0, 15).map((x, i) => <tr key={i} className="border-t border-line"><td className="num py-1 pr-3">{x.date ? fmtDate(x.date) : '—'}</td><td className="py-1 pr-3">{x.insider}<div className="text-[10px] text-fg-3">{x.pos}</div></td><td className={`py-1 pr-3 ${x.kind === 'sale' ? 'text-bad' : x.kind === 'buy' ? 'text-good' : 'text-fg-3'}`}>{x.kind === 'sale' ? 'продажа' : x.kind === 'buy' ? 'покупка' : 'прочее (опционы, подарок)'}</td><td className="num py-1 pr-3 text-right">{x.shares ? Math.round(x.shares).toLocaleString('ru-RU') : '—'}</td><td className="num py-1 pr-3 text-right">{x.value ? big(x.value) : '—'}</td></tr>)}</tbody></table>
          </div>
          <div className="mt-2 text-[11px] text-fg-3">Продажи инсайдеров часто плановые (налоги, диверсификация, программы 10b5-1); покупки на свои деньги встречаются реже и считаются более информативными.</div>
        </>}
      </Panel>
    </div>
  )
}

/* ======================= сравнение с конкурентами ======================= */
export function PeersPanel({ id, all }: { id: string; all?: Record<string, Fundamentals> }) {
  if (!all?.[id]) return null
  const me = all[id]
  let peers = REGISTRY.filter((r) => r.group === 'stock' && all[r.id] && all[r.id].sector === me.sector)
  const bySector = peers.length >= 3
  if (!bySector) peers = REGISTRY.filter((r) => r.group === 'stock' && all[r.id])
  const cols: { k: keyof Fundamentals; l: string; info: string; f: (v: number) => string; lowGood?: boolean }[] = [
    { k: 'marketCap', l: 'Капитализация', info: 'mcap', f: (v) => big(v) },
    { k: 'trailingPE', l: 'P/E', info: 'pe', f: (v) => v.toFixed(1), lowGood: true },
    { k: 'forwardPE', l: 'Fwd P/E', info: 'fpe', f: (v) => v.toFixed(1), lowGood: true },
    { k: 'priceToSalesTrailing12Months', l: 'P/S', info: 'ps', f: (v) => v.toFixed(1), lowGood: true },
    { k: 'revenueGrowth', l: 'Рост выручки', info: 'revg', f: (v) => sgn(v, 0) },
    { k: 'operatingMargins', l: 'Опер. маржа', info: 'margin', f: (v) => pc(v, 0) },
    { k: 'returnOnEquity', l: 'ROE', info: 'roe', f: (v) => pc(v, 0) },
    { k: 'debtToEquity', l: 'Долг/кап.', info: 'de', f: (v) => v.toFixed(0) + '%', lowGood: true },
  ]
  const rank = (k: keyof Fundamentals, lowGood?: boolean) => {
    const vals = peers.map((p) => all[p.id][k] as number).filter((v) => Number.isFinite(v) && (!lowGood || v > 0)).sort((a, b) => a - b)
    const v = me[k] as number; if (!Number.isFinite(v) || vals.length < 2) return ''
    const r = vals.indexOf(v); const place = lowGood ? r + 1 : vals.length - r
    return `${place} из ${vals.length}`
  }
  return (
    <Panel title={<span>Сравнение с конкурентами · {bySector ? `сектор ${me.sector}` : 'все акции реестра'}<MetricInfo k="peers" /></span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px] [&_td]:whitespace-nowrap">
          <thead className="text-[10px] uppercase tracking-[0.06em] text-fg-3"><tr><Th>Компания</Th>{cols.map((c) => <Th key={c.k} r>{c.l}<MetricInfo k={c.info} /></Th>)}</tr></thead>
          <tbody>
            {peers.sort((a, b) => (all[b.id].marketCap ?? 0) - (all[a.id].marketCap ?? 0)).map((p) => { const F = all[p.id]; return (
              <tr key={p.id} className={`border-t border-line ${p.id === id ? 'bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] font-semibold' : ''}`}>
                <td className="py-1.5 pr-3">{p.ticker} <span className="font-normal text-fg-3">{p.name}</span></td>
                {cols.map((c) => { const v = F[c.k] as number; return <td key={c.k} className="num py-1.5 pr-3 text-right">{Number.isFinite(v) && (!c.lowGood || v > 0 || c.k === 'debtToEquity') ? c.f(v) : '—'}</td> })}
              </tr>) })}
            <tr className="border-t-2 border-line text-[11px] text-fg-3"><td className="py-1.5 pr-3">Место {me.shortName ? '' : ''}по показателю</td>{cols.map((c) => <td key={c.k} className="num py-1.5 pr-3 text-right">{rank(c.k, c.lowGood)}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-[11px] text-fg-3">Место: 1 — лучшее (для мультипликаторов и долга — самое низкое значение, для роста, маржи и ROE — самое высокое). Отрицательные P/E (убыток) не ранжируются. Сравниваются только компании из реестра сайта.</div>
      <Src>{me.source} · обновлено {fmtDate(me.updated)}</Src>
    </Panel>
  )
}

/* ======================= дивиденды ======================= */
export function DividendPanel({ s, f }: { s: Series; f?: Fundamentals }) {
  const D = useMemo(() => divStats(s), [s])
  const L = s.c.length - 1, step = Math.max(1, Math.floor(L / 500))
  const yData = useMemo(() => { const o: { i: number; y: number }[] = []; if (D) for (let i = 0; i <= L; i += step) if (Number.isFinite(D.ty[i])) o.push({ i, y: D.ty[i] * 100 }); return o }, [D, L, step])
  if (!D) return null
  const bars = D.annual.map((x) => ({ y: String(x.y), sum: +x.sum.toFixed(4) }))
  return (
    <Panel title={<span>Дивиденды · история выплат и доходность<MetricInfo k="divHist" /></span>}>
      <StatsCard cols={4} items={[
        { label: <ML k="div">Доходность сейчас (12 мес.)</ML>, value: pc(D.yNow, 2), tone: 'accent', hint: `средняя за 5 лет ${pc(D.avg5, 2)}` },
        { label: <ML k="divPct">Выше, чем в … дней за 5 лет</ML>, value: pc(D.pct), hint: D.pct > 0.7 ? 'доходность высокая — цена относительно низкая' : D.pct < 0.3 ? 'доходность низкая — цена относительно высокая' : 'в обычном диапазоне' },
        { label: <ML k="divGrowth">Рост дивиденда, 5 лет</ML>, value: Number.isFinite(D.cagr5) ? sgn(D.cagr5) + '/год' : '—', tone: D.cagr5 > 0 ? 'good' : D.cagr5 < 0 ? 'bad' : undefined, hint: `за 3 года ${Number.isFinite(D.cagr3) ? sgn(D.cagr3) + '/год' : '—'}` },
        { label: <ML k="divStreak">Лет роста подряд</ML>, value: String(D.streak), tone: D.streak >= 5 ? 'good' : undefined, hint: D.cuts.length ? `снижения: ${D.cuts.join(', ')}` : 'снижений в данных нет' },
        { label: <ML k="div">Выплаты за 12 мес.</ML>, value: '$' + D.ttm.toFixed(2), hint: `${D.freq} раз(а) в год` },
        { label: <ML k="div">Последняя выплата</ML>, value: '$' + D.last[1].toFixed(4), hint: `экс-дивиденд ${fmtDate(D.last[0])}` },
        { label: <ML k="payout">Доля прибыли на дивиденды</ML>, value: f?.payoutRatio !== undefined ? pc(f.payoutRatio) : '—', tone: (f?.payoutRatio ?? 0) > 0.9 ? 'bad' : undefined, hint: (f?.payoutRatio ?? 0) > 0.9 ? 'больше 90% — мало запаса' : 'payout ratio' },
        { label: <ML k="divTotal">Вклад дивидендов</ML>, value: `${sgn(D.totalRet, 0)} vs ${sgn(D.priceRet, 0)}`, hint: 'с дивидендами vs только цена, вся история' },
      ]} />
      <div className="mt-3 grid gap-4 xl:grid-cols-2">
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-3">Дивиденд на акцию по годам, $</div>
          <div style={{ height: 200 }}><ResponsiveContainer>
            <BarChart data={bars} margin={{ top: 6, right: 8, bottom: 0, left: -10 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="y" interval={0} stroke="var(--line)" tick={{ fill: 'var(--fg-3)', fontSize: 10 }} tickLine={false} />
              <YAxis stroke="var(--line)" tick={{ fill: 'var(--fg-3)', fontSize: 10 }} tickLine={false} />
              <Tooltip cursor={{ fill: 'color-mix(in srgb, var(--fg) 6%, transparent)' }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', fontSize: 11 }} formatter={(v: any) => ['$' + v, 'за год']} />
              <Bar dataKey="sum" fill="var(--s1)" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer></div>
        </div>
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-3">Дивидендная доходность за 12 мес., %</div>
          <LineChartBox data={yData} x="i" height={200} xFmt={(v) => fmtDate(s.t[Math.round(v)] ?? '')} legend={false} series={[{ key: 'y', name: 'доходность, %', color: 'var(--s1)', width: 1.5 }]} refY={[{ v: D.avg5 * 100, label: 'средняя 5 лет' }]} />
        </div>
      </div>
      <div className="mt-2 text-[11px] text-fg-3">Текущий год не входит в график по годам (выплаты ещё идут). Доходность = выплаты за 12 мес. / цена без дивидендной корректировки. Стратегию «покупать, когда доходность выше средней» и сравнение реинвестирования с выплатой деньгами можно проверить в «Бэктесте стратегий».</div>
      <Src>{srcLine(s)}</Src>
    </Panel>
  )
}
