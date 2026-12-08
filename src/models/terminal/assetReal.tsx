/**
 * «Анализ актива» на реальных данных (режим по умолчанию).
 * Цены: Yahoo Finance (файлы public/data, обновляет GitHub Actions) и Binance для крипты.
 * Никакой синтетики: если данных нет — так и написано.
 */
import { memo, useMemo, useState, type ReactNode } from 'react'
import { Lazy } from '../../components/Lazy'
import { assetById, REGISTRY, type RegistryAsset } from '../../lib/assets'
import { useSeries, useFundamentals, useCryptoExtras, fmtDate, srcLine, type Series, type Fundamentals, type CryptoExtras } from '../../lib/marketData'
import { sma, ema, rsi as rsiF, macd as macdF, bollinger, atr as atrF, crosses, levels as levelsF, periodReturns, range52, alignedReturns, riskMetrics, periodsPerYear, PERIODS, startIndex, idxOnOrBefore, shiftDate } from '../../lib/ta'
import { computeScores } from '../../lib/scores'
import { useNewsBackground } from '../../lib/newsBg'
import { CandleChart, type Overlay } from '../../components/CandleChart'
import { MetricInfo, ML } from '../../components/MetricInfo'
import { Panel, Segmented, StatsCard, CsvButton } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { Surface3D } from '../../components/Surface3D'
import { Histogram } from '../../components/CanvasCharts'
import { makeRng } from '../../lib/rng'
import { histogram, mean, normPdf, quantile, std } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'
import { computeDeep, Conclusion, TechSummaryPanel, SeasonPanel, VolConePanel, EventPanel, EarningsPanel, PeersPanel, DividendPanel, type ConcInput } from './assetDeep'

export type RealParams = { years: number; horizon: number; method: string; rf: number; seed: number }
export const benchOf = (a: RegistryAsset) => (a.group === 'crypto' ? (a.id === 'btc' ? 'spy' : 'btc') : a.id === 'spy' ? 'qqq' : 'spy')
const fmtP = (v: number) => (!Number.isFinite(v) ? '—' : Math.abs(v) >= 1000 ? v.toLocaleString('ru-RU', { maximumFractionDigits: 0 }) : Math.abs(v) >= 10 ? v.toFixed(2) : v.toPrecision(4))
const big = (v?: number) => (v === undefined || v === null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1e12 ? '$' + (v / 1e12).toFixed(2) + ' трлн' : Math.abs(v) >= 1e9 ? '$' + (v / 1e9).toFixed(1) + ' млрд' : Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(0) + ' млн' : '$' + v.toFixed(0))
const sgn = (v: number, d = 1) => (!Number.isFinite(v) ? '—' : (v >= 0 ? '+' : '') + (v * 100).toFixed(d) + '%')
const toneOf = (v: number) => (!Number.isFinite(v) ? '' : v >= 0 ? 'text-good' : 'text-bad')
const NoData = ({ children = 'нет данных' }: { children?: ReactNode }) => <span className="text-fg-3">{children}</span>
const Src = ({ children }: { children: ReactNode }) => <div className="num mt-2 text-[10.5px] text-fg-3">Источник: {children}</div>

export function RealAnalysis({ a, p, kw }: { a: RegistryAsset; p: RealParams; kw: RegExp }) {
  const S = useSeries(a.id)
  const benchId = benchOf(a), benchA = assetById(benchId)!
  const B = useSeries(benchId)
  if (S.loading) return <Panel><div className="py-8 text-center text-[13px] text-fg-3">Загрузка реальных цен {a.binance ? `с Binance (${a.binance})…` : 'из файла данных Yahoo Finance…'}</div></Panel>
  if (!S.data) return (
    <Panel title="Нет данных">
      <div className="py-4 text-[14px]"><b>{a.name}</b>: нет данных. {a.note ?? 'Котировки по этому активу не загружены.'}</div>
      <div className="text-[12px] text-fg-3">Синтетическая модель доступна в режиме «Демо» (переключатель «Режим данных» в параметрах).</div>
    </Panel>
  )
  return <Loaded a={a} s={S.data} b={B.data} bench={benchA} p={p} kw={kw} />
}

function Loaded({ a, s, b, bench, p, kw }: { a: RegistryAsset; s: Series; b: Series | null; bench: RegistryAsset; p: RealParams; kw: RegExp }) {
  const F = useFundamentals(), C = useCryptoExtras(a), news = useNewsBackground(a.id, kw)
  const f = F.data?.[a.id]
  const n = s.c.length, px = s.c[n - 1], prev = s.c[n - 2]
  const ind = useMemo(() => {
    const c = s.c
    return { sma20: sma(c, 20), sma50: sma(c, 50), sma200: sma(c, 200), ema20: ema(c, 20), rsi: rsiF(c, 14), macd: macdF(c), boll: bollinger(c), atr: atrF(s.h, s.l, c, 14), cross: crosses(sma(c, 50), sma(c, 200)), lv: levelsF(s), ret: periodReturns(s), r52: range52(s) }
  }, [s])
  const relStr = useMemo(() => (b ? relativeStrength(s, b) : null), [s, b])
  const fromDate = shiftDate(s.t[n - 1], 0, 0, -p.years)
  const ppy = periodsPerYear(s)
  const ar = useMemo(() => alignedReturns(s, b, fromDate), [s, b, fromDate])
  const own = useMemo(() => alignedReturns(s, null, fromDate), [s, fromDate])
  const M = useMemo(() => {
    const m = riskMetrics(own.r, null, p.rf, ppy), mb = riskMetrics(ar.r, ar.m, p.rf, a.group === 'crypto' && bench.group !== 'crypto' ? 252 : ppy)
    return { ...m, beta: mb.beta, alpha: mb.alpha, corr: mb.corr }
  }, [own, ar, p.rf, ppy, a.group, bench.group])
  const sector = useMemo(() => (F.data && a.group === 'stock' ? sectorMedians(F.data, a.id) : null), [F.data, a.id, a.group])
  const L = n - 1
  const scores = useMemo(() => computeScores({
    price: px, sma50: ind.sma50[L], sma200: ind.sma200[L], rsi: ind.rsi[L], macd: ind.macd.line[L], macdSig: ind.macd.signal[L], rs3m: relStr?.periods['3M'] ?? NaN, benchName: bench.ticker,
    vol: M.vol, ddFromHigh: ind.r52.fromHi, var95: M.var95, group: a.group,
    valuation: a.group === 'stock' && f ? { rel: sector ? VAL_KEYS.map((k) => ({ name: k.label, ratio: (f[k.key] as number) / sector.med[k.key] })) : [], upside: f.targetMeanPrice ? f.targetMeanPrice / px - 1 : undefined } : null,
    crypto: a.group === 'crypto' ? { funding: C.data?.funding?.rate, fng: C.data?.fng?.now, fngLabel: C.data?.fng?.label } : null,
    news: { value: news.value, n: news.n },
  }), [px, ind, L, relStr, bench.ticker, M, a.group, f, sector, C.data, news.value, news.n])
  const daysToEarn = f?.earningsDate ? Math.ceil((+new Date(f.earningsDate + 'T13:30:00Z') - Date.now()) / 86400000) : NaN
  const deep = useMemo(() => computeDeep(s, f), [s, f])
  const conc: ConcInput = useMemo(() => ({
    a, s, f, sectorMed: sector?.med ?? null, benchTicker: bench.ticker, deep: deep, px, sma200: ind.sma200[L], rsi: ind.rsi[L], rs3m: relStr?.periods['3M'] ?? NaN, fromHi: ind.r52.fromHi,
    vol: M.vol, sharpe: M.sharpe, upside: f?.targetMeanPrice ? f.targetMeanPrice / px - 1 : undefined, daysToEarn, funding: C.data?.funding?.rate, fng: C.data?.fng?.now,
  }), [a, s, f, sector, bench.ticker, deep, px, ind, L, relStr, M, daysToEarn, C.data])

  return (
    <>
      {/* шапка */}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 rounded-[6px] border border-line bg-surface px-5 py-4">
        <div>
          <div className="eyebrow text-fg-3">{a.ticker} · {a.cls}{f?.sector ? ` · ${f.sector}` : ''}</div>
          <div className="font-display text-[34px] leading-none">{a.name}</div>
        </div>
        <div className="num text-[28px] leading-none">{fmtP(px)}<MetricInfo k="price" /></div>
        <div className={'num text-[14px] ' + toneOf(px / prev - 1)}>{px >= prev ? '▲' : '▼'} {sgn(px / prev - 1, 2)} {s.live && s.last === new Date().toISOString().slice(0, 10) ? 'сегодня (свеча UTC ещё не закрыта)' : 'за день'}</div>
        <div className="ml-auto text-right">
          <div className="num text-[11px] text-good">● {srcLine(s)}</div>
          <div className="num text-[10.5px] text-fg-3">{s.adjusted ? 'цены скорректированы на сплиты и дивиденды · ' : ''}{s.closeOnly ? 'только цены закрытия · ' : ''}{n} торговых дней с {fmtDate(s.t[0])}</div>
        </div>
      </div>
      {Number.isFinite(daysToEarn) && daysToEarn >= 0 && daysToEarn < 14 && (
        <div className="rounded-[6px] border-2 border-[var(--s4)] bg-[var(--s4)]/10 px-5 py-3 text-[15px] font-semibold">
          ⚠ Отчёт через {daysToEarn} {plural(daysToEarn, 'день', 'дня', 'дней')} ({fmtDate(f!.earningsDate!)}): в дни отчётности цена часто двигается на 5–15%, сигналы ниже менее надёжны.<MetricInfo k="earnings" />
        </div>
      )}
      <SummaryCard sc={scores} />
      <ConclusionM x={conc} />
      {/* доходности по периодам */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[6px] border border-line bg-line sm:grid-cols-5 xl:grid-cols-9">
        {PERIODS.map((k) => (
          <div key={k} className="bg-[var(--surface-solid)] px-3 py-2">
            <div className="text-[9.5px] font-medium uppercase tracking-[0.16em] text-fg-3">{k}{k === '1D' && <MetricInfo k="ret" />}</div>
            <div className={'num text-[16px] ' + toneOf(ind.ret[k])}>{Number.isFinite(ind.ret[k]) ? sgn(ind.ret[k]) : <NoData>—</NoData>}</div>
          </div>
        ))}
        <div className="bg-[var(--surface-solid)] px-3 py-2"><div className="text-[9.5px] font-medium uppercase tracking-[0.16em] text-fg-3">от max 52н<MetricInfo k="hi52" /></div><div className="num text-[16px] text-bad">{sgn(ind.r52.fromHi)}</div><div className="num text-[10px] text-fg-3">{fmtP(ind.r52.hi)}</div></div>
        <div className="bg-[var(--surface-solid)] px-3 py-2"><div className="text-[9.5px] font-medium uppercase tracking-[0.16em] text-fg-3">от min 52н<MetricInfo k="lo52" /></div><div className="num text-[16px] text-good">{sgn(ind.r52.fromLo)}</div><div className="num text-[10px] text-fg-3">{fmtP(ind.r52.lo)}</div></div>
      </div>
      <TechChartM s={s} ind={ind} />
      <TechCardM s={s} ind={ind} />
      <Lazy minHeight={600}><TechSummaryPanelM s={s} d={deep} /></Lazy>
      <Lazy>{relStr && b && <RelStrengthM a={a} bench={bench} rs={relStr} b={b} />}</Lazy>
      {a.group === 'stock' && <Lazy minHeight={500}><FundamentalsM f={f} loading={F.loading} sector={sector} px={px} ticker={a.ticker} /><AnalystsM f={f} px={px} /></Lazy>}
      {a.group === 'stock' && <Lazy minHeight={900}><EarningsPanelM s={s} f={f} d={deep} /><PeersPanelM id={a.id} all={F.data ?? undefined} /></Lazy>}
      <Lazy><DividendPanelM s={s} f={f} /></Lazy>
      {a.group === 'crypto' && <Lazy><CryptoPanelM c={C.data} loading={C.loading} s={s} /></Lazy>}
      <Lazy minHeight={1200}><RiskBlockM s={s} own={own} M={M} bench={bench} p={p} ppy={ppy} /></Lazy>
      <Lazy minHeight={700}><VolConePanelM s={s} d={deep} /><EventPanelM s={s} d={deep} /><SeasonPanelM s={s} d={deep} /></Lazy>
    </>
  )
}
const plural = (n: number, a: string, b: string, c: string) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c)

/* ---------------- сводка ---------------- */
function SummaryCard({ sc }: { sc: ReturnType<typeof computeScores> }) {
  const col = (v: number | null) => (v === null ? 'var(--fg-3)' : v >= 0.8 ? 'var(--good)' : v <= -0.8 ? 'var(--bad)' : 'var(--fg-2)')
  return (
    <div className="rounded-[6px] border border-line bg-surface p-4" data-testid="summary-card">
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-[130px]">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-fg-3">Итоговая оценка<MetricInfo k="scTotal" /></div>
          <div className="num text-[44px] leading-none" style={{ color: !Number.isFinite(sc.total) ? 'var(--fg-3)' : sc.total >= 65 ? 'var(--good)' : sc.total <= 35 ? 'var(--bad)' : 'var(--fg)' }}>{Number.isFinite(sc.total) ? sc.total : '—'}<span className="text-[16px] text-fg-3"> / 100</span></div>
        </div>
        <div className="min-w-[260px] flex-1 text-[13px] leading-relaxed text-fg-2">{sc.text}</div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {sc.blocks.map((b) => (
          <div key={b.key} className="rounded-[5px] border border-line bg-surface-2 px-3 py-2">
            <div className="flex items-center justify-between"><span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-3">{b.title}<MetricInfo k={b.info} /></span>
              <span className="num text-[15px] font-semibold" style={{ color: col(b.score) }}>{b.score === null ? 'н/д' : (b.score > 0 ? '+' : '') + b.score.toFixed(1)}</span></div>
            <div className="relative my-1.5 h-1 rounded-full bg-line">{b.score !== null && <div className="absolute top-0 h-1 rounded-full" style={{ background: col(b.score), left: b.score >= 0 ? '50%' : `${50 + b.score * 25}%`, width: `${Math.abs(b.score) * 25}%` }} />}<div className="absolute -top-0.5 left-1/2 h-2 w-px bg-fg-3" /></div>
            <div className="text-[11.5px] leading-snug text-fg-2">{b.why}</div>
          </div>
        ))}
      </div>
      <div className="mt-2 text-[10.5px] text-fg-3">Не является инвестиционной рекомендацией. Оценка — сводка фактов из данных по прозрачным правилам (см. ⓘ), а не совет покупать или продавать.</div>
    </div>
  )
}

/* ---------------- график и техиндикаторы ---------------- */
type Ind = { sma20: number[]; sma50: number[]; sma200: number[]; ema20: number[]; rsi: number[]; macd: { line: number[]; signal: number[]; hist: number[] }; boll: { mid: number[]; up: number[]; lo: number[] }; atr: number[]; cross: { i: number; type: 'golden' | 'death' }[]; lv: ReturnType<typeof levelsF> }
const RANGES = [{ value: '63', label: '3М' }, { value: '126', label: '6М' }, { value: '252', label: '1Г' }, { value: '756', label: '3Г' }, { value: '1260', label: '5Г' }, { value: '99999', label: 'Всё' }]
function TechChart({ s, ind }: { s: Series; ind: Ind }) {
  const [range, setRange] = useState('252'), [style, setStyle] = useState<'candle' | 'line'>('candle'), [log, setLog] = useState(false)
  const [on, setOn] = useState({ sma20: false, sma50: true, sma200: true, ema20: false, boll: false, levels: true })
  const cryptoDays = s.source.startsWith('Binance') || s.symbol.endsWith('-USD')
  const r = Math.round(Number(range) * (cryptoDays ? 365 / 252 : 1))
  const overlays: Overlay[] = [
    ...(on.sma20 ? [{ name: 'SMA20', data: ind.sma20, color: 'var(--s5)' }] : []),
    ...(on.sma50 ? [{ name: 'SMA50', data: ind.sma50, color: 'var(--s1)' }] : []),
    ...(on.sma200 ? [{ name: 'SMA200', data: ind.sma200, color: 'var(--s3)', width: 1.8 }] : []),
    ...(on.ema20 ? [{ name: 'EMA20', data: ind.ema20, color: 'var(--s6)', dash: true }] : []),
  ]
  const lv = on.levels ? [...ind.lv.support.map((x) => ({ p: x.p, kind: 'support' as const, touches: x.touches })), ...ind.lv.resistance.map((x) => ({ p: x.p, kind: 'resistance' as const, touches: x.touches }))] : []
  const tg = (k: keyof typeof on, label: ReactNode) => (
    <button type="button" onClick={() => setOn({ ...on, [k]: !on[k] })} className={'cursor-pointer rounded-[4px] border px-2 py-0.5 text-[11px] ' + (on[k] ? 'border-accent text-fg' : 'border-line text-fg-3 hover:border-fg-3')}>{label}</button>
  )
  return (
    <Panel title={<span>График · свечи и объём<MetricInfo k="volume" /></span>} actions={<CsvButton rows={() => s.t.map((t, i) => ({ date: t, open: s.o[i], high: s.h[i], low: s.l[i], close: s.c[i], volume: s.v[i] }))} />}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Segmented value={range} onChange={setRange} options={RANGES} />
        <Segmented value={style} onChange={setStyle} options={[{ value: 'candle', label: 'Свечи' }, { value: 'line', label: 'Линия' }]} />
        <button type="button" onClick={() => setLog(!log)} className={'cursor-pointer rounded-[4px] border px-2 py-0.5 text-[11px] ' + (log ? 'border-accent text-fg' : 'border-line text-fg-3')}>лог. шкала</button>
        <span className="mx-1 h-4 w-px bg-line" />
        {tg('sma20', 'SMA20')}{tg('sma50', 'SMA50')}{tg('sma200', 'SMA200')}<MetricInfo k="sma" />{tg('ema20', 'EMA20')}<MetricInfo k="ema" />{tg('boll', 'Боллинджер')}<MetricInfo k="boll" />{tg('levels', 'Уровни')}<MetricInfo k="levels" />
      </div>
      <CandleChart s={s} overlays={overlays} band={on.boll ? { up: ind.boll.up, lo: ind.boll.lo } : null} levels={lv} range={r} logY={log} style={style}
        markers={ind.cross.map((c) => ({ i: c.i, kind: c.type, label: c.type === 'golden' ? 'золотой крест' : 'крест смерти' }))} rsi={ind.rsi} macd={ind.macd} height={560} />
      <div className="mt-1 flex flex-wrap gap-x-4 text-[11px] text-fg-3"><span>колесо — масштаб · перетаскивание — история</span><span><span style={{ color: '#f5b301' }}>▲</span> золотой крест / <span className="text-bad">▼</span> крест смерти (SMA50 × SMA200)<MetricInfo k="cross" /></span><span>RSI<MetricInfo k="rsi" /></span><span>MACD<MetricInfo k="macd" /></span></div>
      <Src>{srcLine(s)}</Src>
    </Panel>
  )
}
function TechCard({ s, ind }: { s: Series; ind: Ind }) {
  const L = s.c.length - 1, px = s.c[L]
  const r = ind.rsi[L], m = ind.macd.line[L], sg = ind.macd.signal[L], h = ind.macd.hist[L], hPrev = ind.macd.hist[L - 1]
  const bb = (px - ind.boll.lo[L]) / (ind.boll.up[L] - ind.boll.lo[L]), bw = (ind.boll.up[L] - ind.boll.lo[L]) / ind.boll.mid[L]
  const a = ind.atr[L], s50 = ind.sma50[L], s200 = ind.sma200[L]
  const last = ind.cross[ind.cross.length - 1]
  const trend = !Number.isFinite(s200) ? 'мало истории' : px > s50 && s50 > s200 ? 'восходящий' : px < s50 && s50 < s200 ? 'нисходящий' : 'смешанный / переход'
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <StatsCard cols={3} items={[
        { label: <ML k="trendState">Тренд</ML>, value: trend, tone: trend === 'восходящий' ? 'good' : trend === 'нисходящий' ? 'bad' : undefined, hint: `SMA50 ${fmtP(s50)} · SMA200 ${fmtP(s200)}` },
        { label: <ML k="rsi">RSI(14)</ML>, value: Number.isFinite(r) ? r.toFixed(1) : '—', tone: r > 70 ? 'bad' : r < 30 ? 'good' : undefined, hint: r > 70 ? 'перекуплен' : r < 30 ? 'перепродан' : 'нейтрально' },
        { label: <ML k="macd">MACD</ML>, value: Number.isFinite(m) ? (m > sg ? 'выше сигнальной' : 'ниже сигнальной') : '—', tone: m > sg ? 'good' : 'bad', hint: `гистограмма ${fmt(h, 3)} · ${Math.abs(h) > Math.abs(hPrev) ? 'усиливается' : 'затухает'}` },
        { label: <ML k="boll">Боллинджер %B</ML>, value: Number.isFinite(bb) ? bb.toFixed(2) : '—', hint: `ширина ${pct(bw, 1)} от SMA20` },
        { label: <ML k="atr">ATR(14)</ML>, value: fmtP(a), hint: pct(a / px, 2) + ' от цены' },
        { label: <ML k="cross">Последний крест</ML>, value: last ? (last.type === 'golden' ? '▲ золотой' : '▼ смерти') : 'не было', tone: last ? (last.type === 'golden' ? 'good' : 'bad') : undefined, hint: last ? fmtDate(s.t[last.i]) : 'за всю историю данных' },
      ]} />
      <Panel title={<span>Поддержка и сопротивление (1 год)<MetricInfo k="levels" /></span>}>
        <div className="grid grid-cols-2 gap-3 text-[12.5px]">
          <div><div className="mb-1 text-[10.5px] uppercase tracking-[0.1em] text-bad">Сопротивление ↑</div>
            {ind.lv.resistance.length ? ind.lv.resistance.slice().reverse().map((x, i) => <div key={i} className="num flex justify-between"><span>{fmtP(x.p)}</span><span className="text-fg-3">{sgn(x.p / px - 1)} · {x.touches}×</span></div>) : <NoData>выше — исторические максимумы</NoData>}</div>
          <div><div className="mb-1 text-[10.5px] uppercase tracking-[0.1em] text-good">Поддержка ↓</div>
            {ind.lv.support.length ? ind.lv.support.map((x, i) => <div key={i} className="num flex justify-between"><span>{fmtP(x.p)}</span><span className="text-fg-3">{sgn(x.p / px - 1)} · {x.touches}×</span></div>) : <NoData />}</div>
        </div>
        <div className="mt-2 text-[10.5px] text-fg-3">Локальные экстремумы ±8 дней, близкие уровни (до 2,5%) объединены; «×» — число касаний.</div>
      </Panel>
    </div>
  )
}

/* ---------------- относительная сила ---------------- */
function relativeStrength(s: Series, b: Series) {
  const bi = new Map(b.t.map((d, i) => [d, i]))
  const from = idxOnOrBefore(s.t, shiftDate(s.t[s.t.length - 1], 0, 0, -1))
  const line: { t: number; date: string; rs: number; a: number; b: number }[] = []
  let a0 = NaN, b0 = NaN, k = 0
  for (let i = Math.max(0, from); i < s.t.length; i++) {
    const j = bi.get(s.t[i]); if (j === undefined) continue
    if (!Number.isFinite(a0)) { a0 = s.c[i]; b0 = b.c[j] }
    line.push({ t: k++, date: s.t[i], rs: (s.c[i] / a0) / (b.c[j] / b0) * 100, a: (s.c[i] / a0) * 100, b: (b.c[j] / b0) * 100 })
  }
  const periods = {} as Record<'1M' | '3M' | '1Y', number>, own = {} as Record<string, number>, ben = {} as Record<string, number>
  for (const k2 of ['1M', '3M', '1Y'] as const) {
    const ia = startIndex(s.t, k2); if (ia < 0) { periods[k2] = NaN; continue }
    const ra = s.c[s.c.length - 1] / s.c[ia] - 1
    const ib = idxOnOrBefore(b.t, s.t[ia]), rb = b.c[b.c.length - 1] / b.c[ib] - 1
    own[k2] = ra; ben[k2] = rb; periods[k2] = (1 + ra) / (1 + rb) - 1
  }
  return { line, periods, own, ben }
}
function RelStrength({ a, bench, rs, b }: { a: RegistryAsset; bench: RegistryAsset; rs: ReturnType<typeof relativeStrength>; b: Series }) {
  const step = Math.max(1, Math.floor(rs.line.length / 400)), data = rs.line.filter((_, i) => i % step === 0 || i === rs.line.length - 1)
  return (
    <Panel title={<span>Относительная сила · {a.ticker} vs {bench.ticker}<MetricInfo k="rs" /></span>}>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <LineChartBox data={data} x="t" height={220} xFmt={(v) => fmtDate(rs.line[Math.round(v)]?.date ?? '')} refY={[{ v: 100, label: '' }]}
          series={[{ key: 'a', name: a.ticker + ' (=100 год назад)', color: 'var(--accent)', width: 2 }, { key: 'b', name: bench.ticker, color: 'var(--fg-3)', width: 1.5 }, { key: 'rs', name: 'отношение ×100', color: 'var(--s3)', width: 1.5, dash: true }]} />
        <div className="space-y-1.5 text-[12.5px]">
          <div className="grid grid-cols-4 text-[10px] uppercase tracking-[0.1em] text-fg-3"><span>Период</span><span className="text-right">{a.ticker}</span><span className="text-right">{bench.ticker}</span><span className="text-right">Разница</span></div>
          {(['1M', '3M', '1Y'] as const).map((k) => (
            <div key={k} className="num grid grid-cols-4 border-t border-line pt-1.5"><span className="text-fg-2">{k}</span><span className={'text-right ' + toneOf(rs.own[k])}>{sgn(rs.own[k])}</span><span className={'text-right ' + toneOf(rs.ben[k])}>{sgn(rs.ben[k])}</span><span className={'text-right font-semibold ' + toneOf(rs.periods[k])}>{sgn(rs.periods[k])}</span></div>
          ))}
          <div className="pt-2 text-[11.5px] text-fg-3">{rs.periods['3M'] >= 0 ? `За 3 месяца ${a.ticker} сильнее ${bench.ticker}.` : `За 3 месяца ${a.ticker} слабее ${bench.ticker}.`} Только общие торговые дни.</div>
        </div>
      </div>
      <Src>{srcLine(b)}</Src>
    </Panel>
  )
}

/* ---------------- фундаментал ---------------- */
type FKey = keyof Fundamentals
const VAL_KEYS: { key: FKey; label: string; info: string }[] = [
  { key: 'trailingPE', label: 'P/E', info: 'pe' }, { key: 'forwardPE', label: 'Forward P/E', info: 'fpe' }, { key: 'pegRatio', label: 'PEG', info: 'peg' },
  { key: 'priceToSalesTrailing12Months', label: 'P/S', info: 'ps' }, { key: 'enterpriseToEbitda', label: 'EV/EBITDA', info: 'evebitda' },
]
const median = (a: number[]) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN }
function sectorMedians(all: Record<string, Fundamentals>, id: string) {
  const me = all[id]; if (!me) return null
  const stocks = REGISTRY.filter((r) => r.group === 'stock' && all[r.id]).map((r) => ({ id: r.id, f: all[r.id] }))
  let peers = stocks.filter((x) => x.f.sector === me.sector)
  const bySector = peers.length >= 3
  if (!bySector) peers = stocks
  const med = {} as Record<string, number>
  for (const k of VAL_KEYS) med[k.key] = median(peers.map((x) => x.f[k.key] as number).filter((v) => v > 0))
  return { med, n: peers.length, label: bySector ? `сектор ${me.sector}: ${peers.map((x) => assetById(x.id)!.ticker).join(', ')}` : `все акции реестра (в секторе ${me.sector} меньше 3 компаний)` }
}
function Fundamentals({ f, loading, sector, px, ticker }: { f?: Fundamentals; loading: boolean; sector: ReturnType<typeof sectorMedians>; px: number; ticker: string }) {
  if (loading) return <Panel title="Фундаментальные показатели"><NoData>загрузка…</NoData></Panel>
  if (!f) return <Panel title="Фундаментальные показатели"><NoData>нет данных — файл фундаментала не содержит этот тикер</NoData></Panel>
  const v = (x?: number, d = 1) => (x === undefined || x === null || !Number.isFinite(x) ? <NoData>нет данных</NoData> : x.toFixed(d))
  const pc = (x?: number) => (x === undefined || x === null || !Number.isFinite(x) ? <NoData>нет данных</NoData> : <span className={x >= 0 ? '' : 'text-bad'}>{(x * 100).toFixed(1)}%</span>)
  const fcfY = f.freeCashflow && f.marketCap ? f.freeCashflow / f.marketCap : NaN
  return (
    <Panel title={<span>Фундаментальные показатели · мультипликаторы vs медиана сектора<MetricInfo k="sector" /></span>}>
      <div className="grid gap-5 xl:grid-cols-2">
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-[10px] uppercase tracking-[0.1em] text-fg-3"><th className="py-1 text-left font-medium">Мультипликатор</th><th className="text-right font-medium">{ticker}</th><th className="text-right font-medium">Медиана</th><th className="text-right font-medium">Разница</th></tr></thead>
          <tbody>
            {VAL_KEYS.map((k) => {
              const x = f[k.key] as number | undefined, m = sector?.med[k.key] ?? NaN, ok = x !== undefined && x !== null && Number.isFinite(x) && x > 0
              const d = ok && Number.isFinite(m) ? x! / m - 1 : NaN
              return (
                <tr key={k.key} className="border-t border-line"><td className="py-1.5">{k.label}<MetricInfo k={k.info} /></td>
                  <td className="num text-right">{ok ? x!.toFixed(1) : <NoData>{x !== undefined && x !== null && x < 0 ? 'убыток' : 'нет данных'}</NoData>}</td>
                  <td className="num text-right text-fg-2">{Number.isFinite(m) ? m.toFixed(1) : '—'}</td>
                  <td className={'num text-right ' + (Number.isFinite(d) ? (d > 0.15 ? 'text-bad' : d < -0.15 ? 'text-good' : 'text-fg-2') : '')}>{Number.isFinite(d) ? (d > 0 ? 'дороже на ' : 'дешевле на ') + Math.abs(d * 100).toFixed(0) + '%' : '—'}</td></tr>
              )
            })}
          </tbody>
        </table>
        <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 text-[12.5px] sm:grid-cols-3">
          {([
            ['Рост выручки г/г', 'revg', pc(f.revenueGrowth)], ['Чистая маржа', 'margin', pc(f.profitMargins)], ['Операц. маржа', 'margin', pc(f.operatingMargins)],
            ['FCF (12 мес.)', 'fcf', f.freeCashflow ? big(f.freeCashflow) : <NoData>нет данных</NoData>], ['Доходность FCF', 'fcf', Number.isFinite(fcfY) ? (fcfY * 100).toFixed(1) + '%' : <NoData>—</NoData>], ['Долг / капитал', 'de', f.debtToEquity !== undefined && f.debtToEquity !== null ? v(f.debtToEquity, 0) + '%' : <NoData>нет данных</NoData>],
            ['Дивиденды', 'div', f.dividendYieldPct ? f.dividendYieldPct.toFixed(2) + '%' : '0% / не платит'], ['ROE', 'roe', pc(f.returnOnEquity)], ['Капитализация', 'mcap', big(f.marketCap)],
          ] as [string, string, ReactNode][]).map(([l, k, val]) => (
            <div key={l} className="border-t border-line pt-1.5"><div className="text-[10px] uppercase tracking-[0.08em] text-fg-3">{l}<MetricInfo k={k} /></div><div className="num text-[14px]">{val}</div></div>
          ))}
          <div className="col-span-full border-t border-line pt-1.5"><div className="text-[10px] uppercase tracking-[0.08em] text-fg-3">Следующий отчёт<MetricInfo k="earnings" /></div>
            <div className="num text-[14px]">{f.earningsDate ? fmtDate(f.earningsDate) : <NoData>нет данных</NoData>}</div></div>
        </div>
      </div>
      <Src>{f.source} · обновлено {fmtDate(f.updated)} · медиана: {sector?.label ?? '—'} · цена для расчётов {fmtP(px)}</Src>
    </Panel>
  )
}
const REC = [['strongBuy', 'Strong Buy', 'var(--good)'], ['buy', 'Buy', 'color-mix(in srgb, var(--good) 60%, var(--fg-3))'], ['hold', 'Hold', 'var(--fg-3)'], ['sell', 'Sell', 'color-mix(in srgb, var(--bad) 60%, var(--fg-3))'], ['strongSell', 'Strong Sell', 'var(--bad)']] as const
const REC_RU: Record<string, string> = { strong_buy: 'Strong Buy', buy: 'Buy', hold: 'Hold', underperform: 'Underperform', sell: 'Sell', none: '—' }
function Analysts({ f, px }: { f?: Fundamentals; px: number }) {
  if (!f) return null
  const rc = f.recCounts, tot = rc ? REC.reduce((a, [k]) => a + (rc[k] ?? 0), 0) : 0
  const up = f.targetMeanPrice ? f.targetMeanPrice / px - 1 : NaN
  const lo = f.targetLowPrice, hi = f.targetHighPrice
  const span = lo && hi ? [Math.min(lo, px) * 0.95, Math.max(hi, px) * 1.05] : null
  const pos = (v: number) => (span ? ((v - span[0]) / (span[1] - span[0])) * 100 : 0)
  return (
    <Panel title={<span>Аналитики<MetricInfo k="consensus" /></span>}>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-4">
            <div className="num text-[22px] font-semibold">{REC_RU[f.recommendationKey ?? 'none'] ?? f.recommendationKey ?? '—'}</div>
            <div className="num text-[12px] text-fg-3">средняя {f.recommendationMean?.toFixed(2) ?? '—'} (1 = Strong Buy … 5 = Sell) · {f.numberOfAnalystOpinions ?? '—'} аналитиков<MetricInfo k="nanalysts" /></div>
          </div>
          {rc && tot > 0 ? (
            <div>
              <div className="flex h-3 overflow-hidden rounded-full">{REC.map(([k, , c]) => rc[k] ? <div key={k} style={{ width: (rc[k] / tot) * 100 + '%', background: c }} title={`${k}: ${rc[k]}`} /> : null)}</div>
              <div className="num mt-1 flex flex-wrap gap-x-3 text-[11px] text-fg-2">{REC.map(([k, l, c]) => <span key={k}><span style={{ color: c }}>■</span> {l} {rc[k] ?? 0}</span>)}</div>
            </div>
          ) : <NoData>распределение голосов: нет данных</NoData>}
          <div>
            <div className="text-[10px] uppercase tracking-[0.08em] text-fg-3">Целевая цена 12 мес. (мин / средняя / макс)<MetricInfo k="target" /></div>
            {span ? (
              <div className="relative mt-5 mb-6 h-1.5 rounded-full bg-line">
                <div className="absolute h-1.5 rounded-full bg-accent/40" style={{ left: pos(lo!) + '%', width: pos(hi!) - pos(lo!) + '%' }} />
                {([[lo!, 'мин'], [f.targetMeanPrice!, 'средняя'], [hi!, 'макс']] as [number, string][]).map(([v, l]) => <div key={l} className="absolute -top-1 h-3.5 w-0.5 bg-fg" style={{ left: pos(v) + '%' }}><span className="num absolute top-4 whitespace-nowrap text-[10.5px] text-fg-2" style={{ transform: `translateX(${pos(v) < 15 ? -5 : pos(v) > 85 ? -95 : -50}%)` }}>{l} {fmtP(v)}</span></div>)}
                <div className="absolute -top-5 whitespace-nowrap text-[10.5px] font-semibold text-accent" style={{ left: pos(px) + '%', transform: `translateX(${pos(px) < 15 ? -5 : pos(px) > 85 ? -95 : -50}%)` }}>▼ сейчас {fmtP(px)}</div>
              </div>
            ) : <div><NoData>нет данных</NoData></div>}
            <div className="num text-[13px]">Потенциал до средней цели<MetricInfo k="upside" />: <b className={toneOf(up)}>{sgn(up)}</b></div>
          </div>
        </div>
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-[0.08em] text-fg-3">Последние изменения рейтингов<MetricInfo k="actions" /></div>
          {f.actions?.length ? (
            <table className="w-full text-[12px]"><tbody>
              {f.actions.slice(0, 10).map((x, i) => (
                <tr key={i} className="border-t border-line"><td className="num py-1 pr-2 text-fg-3">{fmtDate(x.date)}</td><td className="pr-2 font-medium">{x.firm}</td>
                  <td className={'pr-2 ' + (x.action === 'up' ? 'text-good' : x.action === 'down' ? 'text-bad' : 'text-fg-2')}>{ACT[x.action] ?? x.action}</td>
                  <td className="pr-2 text-fg-2">{x.from && x.from !== x.to ? `${x.from} → ` : ''}{x.to}</td><td className="num text-right text-fg-2">{x.pt ? (x.ptPrev && x.ptPrev !== x.pt ? `${fmtP(x.ptPrev)} → ` : '') + fmtP(x.pt) : ''}</td></tr>
              ))}
            </tbody></table>
          ) : <NoData>нет данных</NoData>}
        </div>
      </div>
      <Src>{f.source} · обновлено {fmtDate(f.updated)}</Src>
    </Panel>
  )
}
const ACT: Record<string, string> = { up: '▲ повышение', down: '▼ понижение', main: 'подтверждение', init: 'начало покрытия', reit: 'подтверждение' }

/* ---------------- крипта ---------------- */
function CryptoPanel({ c, loading, s }: { c: CryptoExtras | null; loading: boolean; s: Series }) {
  const fngCol = (v: number) => (v < 25 ? 'var(--bad)' : v < 45 ? 'color-mix(in srgb, var(--bad) 50%, var(--fg-3))' : v <= 55 ? 'var(--fg-2)' : v <= 75 ? 'color-mix(in srgb, var(--good) 50%, var(--fg-3))' : 'var(--good)')
  const t = (x?: { time: string }) => (x ? ' · ' + new Date(x.time).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
  const vol30 = s.v.slice(-30).reduce((a, b) => a + b, 0) / Math.min(30, s.v.length)
  return (
    <Panel title="Крипто-показатели: фьючерсы, настроения, капитализация">
      {loading && <NoData>загрузка…</NoData>}
      <StatsCard items={[
        { label: <ML k="funding">Funding rate (8 ч)</ML>, value: c?.funding ? (c.funding.rate * 100).toFixed(4) + '%' : 'нет данных', tone: c?.funding ? (c.funding.rate > 0.0005 ? 'bad' : c.funding.rate < 0 ? 'good' : undefined) : undefined, hint: c?.funding ? `≈ ${(c.funding.rate * 3 * 365 * 100).toFixed(1)}% годовых · ${c.funding.source}${t(c.funding)}` : 'Binance Futures недоступен или пары нет' },
        { label: <ML k="oi">Открытый интерес</ML>, value: c?.oi ? big(c.oi.usd) : 'нет данных', hint: c?.oi ? `${c.oi.source}${t(c.oi)}` : 'Binance Futures' },
        { label: <ML k="fng">Страх и жадность</ML>, value: c?.fng ? <span style={{ color: fngCol(c.fng.now) }}>{c.fng.now} · {c.fng.label}</span> : 'нет данных', hint: c?.fng ? `${c.fng.source}${t(c.fng)} · индекс всего крипторынка` : '' },
        { label: <ML k="mcap">Капитализация</ML>, value: c?.market ? big(c.market.mcap) : 'нет данных', hint: c?.market ? `#${c.market.rank} · ${c.market.source}${t(c.market)}` : '' },
        { label: <ML k="cvol24">Объём 24 ч</ML>, value: c?.market ? big(c.market.vol24) : 'нет данных', hint: c?.market ? `${(c.market.vol24 / c.market.mcap * 100).toFixed(1)}% капитализации` : `Binance спот, среднее 30 дн.: ${big(vol30)}` },
      ]} />
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {c?.fng && <div><div className="mb-1 text-[11px] text-fg-3">Индекс страха и жадности · год</div>
          <LineChartBox data={c.fng.hist.map((x, i) => ({ i, v: x.v, d: x.t }))} x="i" height={180} yDomain={[0, 100]} xFmt={(v) => fmtDate(c.fng!.hist[Math.round(v)]?.t ?? '')} legend={false}
            series={[{ key: 'v', name: 'индекс', color: 'var(--s4)', width: 1.5 }]} refY={[{ v: 25, label: 'страх' }, { v: 75, label: 'жадность' }]} /></div>}
        {c?.oi && c.oi.hist.length > 1 && <div><div className="mb-1 text-[11px] text-fg-3">Открытый интерес · 30 дней, $ млрд</div>
          <LineChartBox data={c.oi.hist.map((x, i) => ({ i, v: x.usd / 1e9 }))} x="i" height={180} xFmt={(v) => fmtDate(c.oi!.hist[Math.round(v)]?.t ?? '')} legend={false}
            series={[{ key: 'v', name: 'OI', color: 'var(--s1)', width: 1.5, area: true }]} /></div>}
      </div>
    </Panel>
  )
}

/* ---------------- риск и прогноз ---------------- */
function RiskBlock({ s, own, M, bench, p, ppy }: { s: Series; own: { r: number[]; t: string[] }; M: ReturnType<typeof riskMetrics>; bench: RegistryAsset; p: RealParams; ppy: number }) {
  const R = own.r
  const series = useMemo(() => {
    const out: { t: number; dd: number; vol: number }[] = []
    let eq = 1, peak = 1
    const step = Math.max(1, Math.floor(R.length / 600)), W = 63
    for (let i = 0; i < R.length; i++) {
      eq *= Math.exp(R[i]); peak = Math.max(peak, eq)
      if (i % step === 0 || i === R.length - 1) { const w = R.slice(Math.max(0, i - W + 1), i + 1); out.push({ t: i, dd: eq / peak - 1, vol: w.length > 20 ? std(w) * Math.sqrt(ppy) : NaN }) }
    }
    return out
  }, [R, ppy])
  const S0 = s.c[s.c.length - 1]
  const fc = useMemo(() => {
    const rng = makeRng(p.seed + 7), N = 4000, H = p.horizon, slices = 24, mu = mean(R), sd = std(R)
    const snaps: number[][] = Array.from({ length: slices + 1 }, () => [])
    for (let k = 0; k < N; k++) {
      let x = 0; snaps[0].push(S0)
      for (let t = 1; t <= H; t++) { x += p.method === 'bootstrap' ? R[rng.int(R.length)] : mu + sd * rng.normal(); const q = (t * slices) / H; if (Number.isInteger(q)) snaps[q].push(S0 * Math.exp(x)) }
    }
    const final = snaps[slices].slice().sort((a, b) => a - b)
    const lo = Math.max(0, quantile(final, 0.01, true)), hi = quantile(final, 0.97, true), nb = 34
    const xs = Array.from({ length: nb }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / nb), ts = snaps.map((_, q) => Math.round((q * H) / slices))
    const z = snaps.map((arr, q) => (q === 0 ? xs.map(() => NaN) : histogram(arr, nb, [lo, hi]).map((b) => b.density)))
    const fan = snaps.map((arr, q) => { const o = arr.slice().sort((a, b) => a - b); return { t: ts[q], p05: quantile(o, 0.05, true), p25: quantile(o, 0.25, true), p50: quantile(o, 0.5, true), p75: quantile(o, 0.75, true), p95: quantile(o, 0.95, true) } })
    return { xs, ts: ts.slice(3), z: z.slice(3), fan, pLoss: final.filter((v) => v < S0).length / final.length, median: quantile(final, 0.5, true), p05: quantile(final, 0.05, true), p95: quantile(final, 0.95, true) }
  }, [R, p.horizon, p.method, p.seed, S0])
  const bins = useMemo(() => histogram(R, 70), [R])
  const mu = mean(R), sd = std(R)
  const per = `${fmtDate(own.t[0] ?? s.t[0])} — ${fmtDate(s.last)} (${fmt(M.years, 1)} г.)`
  const dt = (i: number) => fmtDate(own.t[Math.min(own.t.length - 1, Math.max(0, Math.round(i)))] ?? '')
  return (
    <>
      <Panel title={<span>Риск и доходность на реальных данных · {per}</span>}>
        <StatsCard items={[
          { label: <ML k="cagr">CAGR</ML>, value: pct(M.cagr, 1), tone: M.cagr >= 0 ? 'good' : 'bad', hint: `итого ${sgn(M.total, 0)}` },
          { label: <ML k="vol">Волатильность</ML>, value: pct(M.vol, 1), hint: 'годовая' },
          { label: <ML k="sharpe">Sharpe</ML>, value: fmt(M.sharpe, 2), tone: 'accent', hint: `rf = ${pct(p.rf, 2)}` },
          { label: <ML k="sortino">Sortino</ML>, value: fmt(M.sortino, 2) },
          { label: <ML k="mdd">Max drawdown</ML>, value: pct(M.mdd, 1), tone: 'bad', hint: `${dt(M.mddStart - 1)} → ${dt(M.mddEnd - 1)}` },
          { label: <ML k="calmar">Calmar</ML>, value: fmt(M.calmar, 2) },
          { label: <ML k="beta">Бета к {bench.ticker}</ML>, value: Number.isFinite(M.beta) ? fmt(M.beta, 2) : 'нет данных', hint: Number.isFinite(M.corr) ? `корреляция ${fmt(M.corr, 2)}` : '' },
          { label: <ML k="alpha">Альфа (год)</ML>, value: Number.isFinite(M.alpha) ? pct(M.alpha, 1) : 'нет данных', tone: M.alpha >= 0 ? 'good' : 'bad' },
          { label: <ML k="var">VaR 1д 95 / 99</ML>, value: `${pct(M.var95, 2)} / ${pct(M.var99, 2)}`, hint: 'исторический' },
          { label: <ML k="cvar">CVaR 95</ML>, value: pct(M.cvar95, 2) },
          { label: <ML k="skew">Асимметрия</ML>, value: fmt(M.skew, 2) },
          { label: <ML k="kurt">Эксцесс</ML>, value: fmt(M.kurt, 1), hint: 'у нормального 0' },
        ]} />
        <Src>{srcLine(s)} · дневные лог-доходности, {Math.round(ppy)} торговых дней в году · бенчмарк {bench.ticker} (общие даты)</Src>
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={<span>Просадки (underwater)<MetricInfo k="dd" /></span>}>
          <LineChartBox data={series} x="t" height={200} xFmt={dt} series={[{ key: 'dd', name: 'просадка', color: 'var(--bad)', area: true, width: 1.5 }]} legend={false} />
        </Panel>
        <Panel title={<span>Скользящая волатильность · 63 дня<MetricInfo k="rollvol" /></span>}>
          <LineChartBox data={series} x="t" height={200} xFmt={dt} series={[{ key: 'vol', name: 'σ годовая', color: 'var(--s1)', width: 1.5 }]} legend={false} refY={[{ v: M.vol, label: 'средняя' }]} />
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel title={`Прогнозное распределение цены · 3D · ${p.horizon} торговых дней · ${p.method === 'bootstrap' ? 'бутстреп реальных дней' : 'GBM'}`}>
          <Surface3D xs={fc.xs} ys={fc.ts} z={fc.z} height={420} xLabel="цена" yLabel="дней вперёд" zLabel="плотность" xFmt={(v) => fmtP(v)} yFmt={(v) => String(Math.round(v))} zFmt={(v) => fmt(v, 3)} initial={{ yaw: -0.5, pitch: 0.55 }} />
        </Panel>
        <div className="space-y-4">
          <StatsCard cols={2} items={[
            { label: <ML k="fcMedian">Медиана через {p.horizon}д</ML>, value: fmtP(fc.median), tone: 'accent', hint: sgn(fc.median / S0 - 1) },
            { label: <ML k="fcLoss">P(убыток)</ML>, value: pct(fc.pLoss, 1), tone: 'bad' },
            { label: <ML k="fcQ">Квантиль 5%</ML>, value: fmtP(fc.p05), hint: sgn(fc.p05 / S0 - 1) },
            { label: <ML k="fcQ">Квантиль 95%</ML>, value: fmtP(fc.p95), hint: sgn(fc.p95 / S0 - 1) },
          ]} />
          <Panel title="Веер прогноза">
            <LineChartBox data={fc.fan} x="t" height={200} xLabel="дней вперёд"
              series={[{ key: 'p95', name: '95%', color: 'var(--s1)', dash: true }, { key: 'p75', name: '75%', color: 'var(--s1)' }, { key: 'p50', name: 'медиана', color: 'var(--accent)', width: 2.5 }, { key: 'p25', name: '25%', color: 'var(--s1)' }, { key: 'p05', name: '5%', color: 'var(--s1)', dash: true }]} refY={[{ v: S0, label: 'сейчас' }]} />
          </Panel>
          <div className="text-[11px] text-fg-3">Прогноз — 4000 траекторий из реальных дневных доходностей за выбранный период ({R.length} дней). Это статистика прошлого, а не предсказание.</div>
        </div>
      </div>
      <Panel title="Распределение реальных дневных доходностей vs нормальное">
        <Histogram bins={bins} height={220} color="var(--s1)" overlay={bins.map((b) => ({ x: b.x, y: normPdf(b.x, mu, sd) }))} overlayLabel="нормальное с теми же μ, σ" xLabel="дневная доходность" refLines={[{ v: -M.var99, label: 'VaR 99%' }]} />
      </Panel>
    </>
  )
}

/* мемоизированные блоки: не перерисовываются, когда меняются только новости или сводная оценка */
const TechChartM = memo(TechChart), TechCardM = memo(TechCard), RelStrengthM = memo(RelStrength), FundamentalsM = memo(Fundamentals), AnalystsM = memo(Analysts)
const CryptoPanelM = memo(CryptoPanel), RiskBlockM = memo(RiskBlock), ConclusionM = memo(Conclusion), TechSummaryPanelM = memo(TechSummaryPanel), EarningsPanelM = memo(EarningsPanel)
const PeersPanelM = memo(PeersPanel), DividendPanelM = memo(DividendPanel), VolConePanelM = memo(VolConePanel), EventPanelM = memo(EventPanel), SeasonPanelM = memo(SeasonPanel)
