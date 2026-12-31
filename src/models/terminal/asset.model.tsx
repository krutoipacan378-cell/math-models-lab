import { useEffect, useMemo, useState } from 'react'
import { Lazy } from '../../components/Lazy'
import { REGISTRY, GROUP_LABEL, assetById, type AssetGroup } from '../../lib/assets'
import { NEWS_TARGETS, ensureAssetNews, timeAgo, useNews } from '../../lib/news'
import { NewsImpact } from '../../components/NewsImpact'
import { defineModel, type ViewProps } from '../types'
import { Surface3D } from '../../components/Surface3D'
import { Button, CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { ASSETS, FACTORS } from './portfolio.model'
import { LineChartBox } from '../../components/charts'
import { Histogram } from '../../components/CanvasCharts'
import { makeRng } from '../../lib/rng'
import { exKurtosis, histogram, mean, normPdf, quantile, skewness, std } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'
import { ML } from '../../components/MetricInfo'
import { RealAnalysis } from './assetReal'
import { useSeries } from '../../lib/marketData'

type P = { mode: string; profile: string; years: number; horizon: number; method: string; rf: number; seed: number }

// Активы берутся из общего реестра src/lib/assets.ts (калибровка ≈ по истории 2019–2024).
export const PROFILES: Record<string, { name: string; ticker: string; cls: string; beta: number; idio: number; drift: number; jump: number; binance?: string }> =
  Object.fromEntries(REGISTRY.map((a) => [a.id, { name: a.name, ticker: a.ticker, cls: a.cls, ...a.profile }]))
type Hist = { ast: number[]; mkt: number[]; p0?: number; source?: string; noBench?: boolean }

async function binanceCloses(sym: string) {
  const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${sym}USDT&interval=1d&limit=1000`)
  if (!r.ok) throw new Error('Binance недоступен: ' + r.status)
  const rows = (await r.json()) as unknown[][]
  const c = rows.map((k) => Number(k[4])) as number[] & { last?: number }
  c.last = Number(rows[rows.length - 1][6])
  return c
}
const logRets = (c: number[]) => c.slice(1).map((v, i) => Math.log(v / c[i]))
/** CSV с ценами закрытия (формат выгрузки Yahoo Finance: Date,…,Close,Adj Close,…). */
function parseCsv(text: string) {
  const lines = text.trim().split(/\r?\n/)
  const head = lines[0].split(',').map((h) => h.trim().toLowerCase())
  let col = head.indexOf('adj close'); if (col < 0) col = head.indexOf('close'); if (col < 0) col = head.length - 1
  const c = lines.slice(1).map((l) => Number(l.split(',')[col])).filter((v) => Number.isFinite(v) && v > 0)
  if (c.length < 30) throw new Error('В CSV меньше 30 цен')
  return c
}
const TD = 252

/** Синтетическая история: рынок с GARCH(1,1)-волатильностью + актив = α + β·рынок + специфический шум со скачками. */
export function simulateHistory(p: P): Hist {
  const pr = PROFILES[p.profile], rng = makeRng(p.seed), n = Math.round(p.years * TD)
  const vLong = 0.17 ** 2 / TD, a = 0.08, b = 0.9, w = vLong * (1 - a - b)
  let v = vLong, rPrev = 0
  const mkt: number[] = [], ast: number[] = []
  for (let t = 0; t < n; t++) {
    v = w + a * rPrev * rPrev + b * v
    const rm = 0.07 / TD - v / 2 + Math.sqrt(v) * rng.normal()
    let e = (pr.idio / Math.sqrt(TD)) * rng.normal()
    if (rng() < pr.jump) e += (rng() < 0.6 ? -1 : 1) * (0.05 + 0.1 * rng()) * (pr.idio / 0.3)
    const ra = pr.drift / TD + pr.beta * rm + e
    mkt.push(rm); ast.push(ra); rPrev = rm
  }
  return { mkt, ast }
}

export function metrics(r: number[], m: number[], rf: number) {
  const n = r.length, mu = mean(r), sd = std(r)
  let eq = 1, peak = 1, mdd = 0
  const curve: number[] = [1]
  for (const x of r) { eq *= Math.exp(x); curve.push(eq); peak = Math.max(peak, eq); mdd = Math.min(mdd, eq / peak - 1) }
  const cagr = Math.pow(eq, TD / n) - 1, vol = sd * Math.sqrt(TD)
  const down = Math.sqrt(mean(r.map((x) => Math.min(0, x - rf / TD) ** 2))) * Math.sqrt(TD)
  const mm = mean(m), cov = mean(r.map((x, i) => (x - mu) * (m[i] - mm))), beta = cov / std(m) ** 2
  const alpha = (mu - rf / TD - beta * (mm - rf / TD)) * TD
  const sorted = r.slice().sort((x, y) => x - y)
  return { cagr, vol, sharpe: (mu * TD - rf) / vol, sortino: (mu * TD - rf) / down, mdd, calmar: cagr / Math.abs(mdd || 1), beta, alpha, corr: cov / (sd * std(m)), var95: -quantile(sorted, 0.05), var99: -quantile(sorted, 0.01), skew: skewness(r), kurt: exKurtosis(r), curve }
}

function View(props: ViewProps<P>) {
  const { params: p, setParam } = props
  const a = assetById(p.profile) ?? assetById('nvda')!
  const kw = useMemo(() => newsKw(a.id, a.name), [a.id, a.name])
  const S = useSeries(p.mode === 'demo' ? null : a.id) // кэшируется: тот же запрос, что в RealAnalysis
  if (p.mode === 'demo') return <DemoView {...props} />
  return (
    <>
      <AssetPicker value={p.profile} onPick={(id) => setParam('profile', id)} />
      <RealAnalysis a={a} p={p} kw={kw} />
      <Lazy minHeight={400}><AssetNews id={a.id} name={a.name} /><NewsImpact asset={a.id} name={a.name} kw={kw} series={S.data} /></Lazy>
    </>
  )
}

/** Прежний режим (синтетическая модель + кнопка Binance + CSV) — теперь «Демо». */
function DemoView({ params: p, setParam }: ViewProps<P>) {
  const pr = PROFILES[p.profile] ?? PROFILES.nvda
  const [real, setReal] = useState<{ id: string; h: Hist } | null>(null)
  const [loading, setLoading] = useState(false), [err, setErr] = useState('')
  const synth = useMemo(() => simulateHistory(p), [p.profile, p.years, p.seed])
  const hist = real && real.id === p.profile ? real.h : synth
  const M = useMemo(() => metrics(hist.ast, hist.mkt, p.rf), [hist, p.rf])
  const loadBinance = async () => {
    setLoading(true); setErr('')
    try {
      const c = await binanceCloses(pr.binance!)
      const bench = pr.binance === 'BTC' || !pr.cls.startsWith('Крипто') ? null : logRets(await binanceCloses('BTC'))
      const ast = logRets(c), n = Math.min(ast.length, bench?.length ?? ast.length)
      setReal({ id: p.profile, h: { ast: ast.slice(-n), mkt: bench ? bench.slice(-n) : ast.slice(-n), p0: c[c.length - 1 - n], source: `Binance ${pr.binance}/USDT · ${n} дн. по ${new Date(c.last!).toLocaleDateString('ru-RU')}${bench ? ' · бенчмарк BTC' : ''}`, noBench: !bench } })
    } catch (e) { setErr((e as Error).message) } finally { setLoading(false) }
  }
  const loadCsv = async (f: File) => {
    setErr('')
    try { const c = parseCsv(await f.text()), ast = logRets(c); setReal({ id: p.profile, h: { ast, mkt: ast, p0: c[0], source: `CSV ${f.name} · ${ast.length} дн.`, noBench: true } }) } catch (e) { setErr((e as Error).message) }
  }
  const fa = ASSETS.find((a) => a.id === p.profile) ?? assetById(p.profile)?.factor
  const rolling = useMemo(() => {
    const W = 63, slices = 22, nb = 28, R = hist.ast, lim = Math.max(...R.map(Math.abs)) * 0.6
    const xs = Array.from({ length: nb }, (_, i) => -lim + ((i + 0.5) * 2 * lim) / nb), ys: number[] = [], z: number[][] = []
    for (let k = 0; k < slices; k++) {
      const end = Math.round(W + ((R.length - W) * k) / (slices - 1)), win = R.slice(Math.max(0, end - W), end)
      ys.push(end / TD); z.push(histogram(win, nb, [-lim, lim]).map((b) => b.density))
    }
    return { xs, ys, z }
  }, [hist])
  const series = useMemo(() => {
    let a = hist.p0 ?? 100, m = 100, peak = a
    const out: { t: number; asset: number; market: number; dd: number; vol: number }[] = []
    const step = Math.max(1, Math.floor(hist.ast.length / 700))
    for (let i = 0; i < hist.ast.length; i++) {
      a *= Math.exp(hist.ast[i]); m *= Math.exp(hist.mkt[i]); peak = Math.max(peak, a)
      if (i % step === 0) {
        const win = hist.ast.slice(Math.max(0, i - 62), i + 1)
        out.push({ t: i / TD, asset: a, market: m, dd: a / peak - 1, vol: win.length > 10 ? std(win) * Math.sqrt(TD) : NaN })
      }
    }
    return out
  }, [hist])
  const S0 = series[series.length - 1].asset
  // Прогноз: бутстреп исторических дней или GBM с оценёнными μ, σ
  const fc = useMemo(() => {
    const rng = makeRng(p.seed + 7), N = 4000, H = p.horizon, slices = 24
    const mu = mean(hist.ast), sd = std(hist.ast), R = hist.ast
    const snaps: number[][] = Array.from({ length: slices + 1 }, () => [])
    for (let k = 0; k < N; k++) {
      let x = 0
      snaps[0].push(S0)
      for (let t = 1; t <= H; t++) {
        x += p.method === 'bootstrap' ? R[rng.int(R.length)] : mu + sd * rng.normal()
        const s = (t * slices) / H
        if (Number.isInteger(s)) snaps[s].push(S0 * Math.exp(x))
      }
    }
    const final = snaps[slices].slice().sort((a, b) => a - b)
    const lo = Math.max(0, quantile(final, 0.01)), hi = quantile(final, 0.97)
    const nb = 34, xs = Array.from({ length: nb }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / nb)
    const ts = snaps.map((_, s) => Math.round((s * H) / slices))
    const z = snaps.map((arr, s) => {
      if (s === 0) return xs.map(() => NaN)
      const b = histogram(arr, nb, [lo, hi]); return b.map((q) => q.density)
    })
    // срез t=0 не нужен
    const fan = snaps.map((arr, s) => { const q = arr.slice().sort((a, b) => a - b); return { t: ts[s], p05: quantile(q, 0.05), p25: quantile(q, 0.25), p50: quantile(q, 0.5), p75: quantile(q, 0.75), p95: quantile(q, 0.95) } })
    return { xs, ts: ts.slice(3), z: z.slice(3), fan, final, pLoss: final.filter((v) => v < S0).length / final.length, median: quantile(final, 0.5), p05: quantile(final, 0.05), p95: quantile(final, 0.95) }
  }, [hist, p.horizon, p.method, p.seed, S0])
  const bins = useMemo(() => histogram(hist.ast, 70), [hist])
  const mu = mean(hist.ast), sd = std(hist.ast)
  const overlay = bins.map((b) => ({ x: b.x, y: normPdf(b.x, mu, sd) }))
  const tone = (v: number) => (v >= 0 ? 'good' : 'bad') as 'good' | 'bad'
  return (
    <>
      <AssetPicker value={p.profile} onPick={(id) => setParam('profile', id)} />
      <div className="rounded-[6px] border-2 border-dashed border-[var(--s4)] px-4 py-2 text-[13px]"><b>Режим «Демо»</b> — {real?.id === p.profile ? 'загружены цены из Binance/CSV, остальное как раньше.' : 'синтетические данные (откалиброванная модель), не реальные цены.'} Реальные данные — переключатель «Режим данных» → «Реальные данные».</div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 rounded-[6px] border border-line bg-surface px-5 py-4">
        <div>
          <div className="eyebrow text-fg-3">{pr.ticker} · {pr.cls}</div>
          <div className="font-display text-[34px] leading-none">{pr.name}</div>
        </div>
        <div className="num text-[28px] leading-none">{S0.toFixed(2)}</div>
        <div className={'num text-[14px] ' + (M.cagr >= 0 ? 'text-good' : 'text-bad')}>{M.cagr >= 0 ? '▲' : '▼'} {pct(M.cagr, 2)} CAGR · {fmt(hist.ast.length / TD, 2)} л.</div>
        <div className="ml-auto flex flex-col items-end gap-2">
          <div className="flex flex-wrap gap-2">
            {pr.binance && <Button variant="primary" onClick={loadBinance} disabled={loading}>{loading ? 'Загрузка…' : 'Реальные цены · Binance'}</Button>}
            <label className="inline-flex cursor-pointer items-center rounded-[4px] border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-medium hover:border-fg-3">CSV (Yahoo Finance)<input type="file" accept=".csv" className="hidden" onChange={(e) => e.target.files?.[0] && loadCsv(e.target.files[0])} /></label>
            {real?.id === p.profile && <Button variant="ghost" onClick={() => setReal(null)}>× модель</Button>}
          </div>
          <div className="num text-[11px] text-fg-3">{real?.id === p.profile ? <span className="text-good">● {hist.source}</span> : '○ откалиброванная модель (синтетика)'} · σ {pct(M.vol, 1)}</div>
        </div>
      </div>
      {err && <Note tone="error">{err}</Note>}
      {fa && (
        <Panel title="Факторные экспозиции (модель Терминала)">
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
            {FACTORS.map((f, k) => fa.B[k] !== 0 && (
              <div key={f} className="flex items-center gap-2 text-[12px]"><span className="w-16 text-fg-2">{f}</span>
                <div className="h-1.5 flex-1 rounded-full bg-surface-2"><div className="h-1.5 rounded-full bg-accent" style={{ width: Math.min(100, Math.abs(fa.B[k]) / 2 * 100) + '%', opacity: fa.B[k] < 0 ? 0.5 : 1 }} /></div>
                <span className="num w-10 text-right">{fmt(fa.B[k], 2)}</span></div>
            ))}
            <div className="flex items-center gap-2 text-[12px]"><span className="w-16 text-fg-2">Специф.</span><span className="num ml-auto">σ {pct(fa.idio, 0)}</span></div>
          </div>
        </Panel>
      )}
      <AssetNews id={p.profile} name={pr.name} />
      <NewsImpact asset={p.profile} name={pr.name} kw={newsKw(p.profile, pr.name)} />
      <StatsCard items={[
        { label: <ML k="sharpe">Sharpe</ML>, value: fmt(M.sharpe, 3), tone: 'accent' },
        { label: <ML k="sortino">Sortino</ML>, value: fmt(M.sortino, 3) },
        { label: <ML k="mdd">Max drawdown</ML>, value: pct(M.mdd, 1), tone: 'bad', hint: `Calmar ${fmt(M.calmar, 2)}` },
        { label: <ML k="alpha">{hist.noBench ? 'Бета / альфа' : 'Alpha (Йенсен)'}</ML>, value: hist.noBench ? '—' : pct(M.alpha, 2), tone: hist.noBench ? undefined : tone(M.alpha), hint: hist.noBench ? 'нет бенчмарка' : `β = ${fmt(M.beta, 3)}${real?.id === p.profile ? (pr.binance ? ' к BTC' : '') : ` (истинная ${pr.beta})`}` },
        { label: <ML k="var">VaR 1д · 95 / 99</ML>, value: `${pct(M.var95, 2)} / ${pct(M.var99, 2)}`, hint: 'исторический' },
        { label: <ML k="kurt">Асимметрия / эксцесс</ML>, value: `${fmt(M.skew, 2)} / ${fmt(M.kurt, 2)}`, hint: 'у нормального 0 / 0' },
      ]} />
      <Panel title="Цена актива и бенчмарка" actions={<CsvButton rows={() => series} />}>
        <LineChartBox data={series} x="t" height={280} xLabel="годы" logY
          series={[{ key: 'asset', name: pr.name, color: 'var(--accent)', width: 2 }, ...(hist.noBench ? [] : [{ key: 'market', name: real?.id === p.profile ? 'BTC (индекс)' : 'рынок (индекс 100)', color: 'var(--fg-3)', width: 1.5 }])]} />
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Просадки (underwater)">
          <LineChartBox data={series} x="t" height={200} xLabel="годы" series={[{ key: 'dd', name: 'просадка', color: 'var(--bad)', area: true, width: 1.5 }]} legend={false} />
        </Panel>
        <Panel title="Скользящая волатильность · 63 дня (кластеры GARCH)">
          <LineChartBox data={series} x="t" height={200} xLabel="годы" series={[{ key: 'vol', name: 'σ годовая', color: 'var(--s1)', width: 1.5 }]} legend={false} refY={[{ v: M.vol, label: 'средняя' }]} />
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel title={`Прогнозное распределение цены · 3D · ${p.horizon} дней`}>
          <Surface3D xs={fc.xs} ys={fc.ts} z={fc.z} height={440} xLabel="цена" yLabel="дней вперёд" zLabel="плотность" xFmt={(v) => fmt(v, 3)} yFmt={(v) => String(Math.round(v))} zFmt={(v) => fmt(v, 3)} initial={{ yaw: -0.5, pitch: 0.55 }} />
        </Panel>
        <div className="space-y-4">
          <StatsCard cols={2} items={[
            { label: <ML k="fcMedian">Медиана через {p.horizon}д</ML>, value: (fc.median).toFixed(2), tone: 'accent', hint: pct(fc.median / S0 - 1, 1) },
            { label: <ML k="fcLoss">P(убыток)</ML>, value: pct(fc.pLoss, 1), tone: 'bad' },
            { label: <ML k="fcQ">Квантиль 5%</ML>, value: (fc.p05).toFixed(2), hint: pct(fc.p05 / S0 - 1, 1) },
            { label: <ML k="fcQ">Квантиль 95%</ML>, value: (fc.p95).toFixed(2), hint: pct(fc.p95 / S0 - 1, 1) },
          ]} />
          <Panel title="Веер прогноза">
            <LineChartBox data={fc.fan} x="t" height={200} xLabel="дней вперёд"
              series={[{ key: 'p95', name: '95%', color: 'var(--s1)', dash: true }, { key: 'p75', name: '75%', color: 'var(--s1)' }, { key: 'p50', name: 'медиана', color: 'var(--accent)', width: 2.5 }, { key: 'p25', name: '25%', color: 'var(--s1)' }, { key: 'p05', name: '5%', color: 'var(--s1)', dash: true }]} refY={[{ v: S0, label: 'сейчас' }]} />
          </Panel>
        </div>
      </div>
      <Panel title="Эволюция распределения доходностей · 3D · окно 63 дня">
        <Surface3D xs={rolling.xs} ys={rolling.ys} z={rolling.z} height={420} xLabel="дневная доходность" yLabel="годы истории" zLabel="плотность" xFmt={(v) => pct(v, 0)} yFmt={(v) => fmt(v, 2)} zFmt={(v) => fmt(v, 3)} initial={{ yaw: -0.6, pitch: 0.6 }} />
        <div className="mt-1 text-[11px] text-fg-3">Узкий высокий пик — спокойный рынок; низкий широкий «холм» — кризисный режим высокой волатильности.</div>
      </Panel>
      <Panel title="Распределение дневных доходностей vs нормальное">
        <Histogram bins={bins} height={220} color="var(--s1)" overlay={overlay} overlayLabel="нормальное с теми же μ, σ" xLabel="дневная доходность" refLines={[{ v: -M.var99, label: 'VaR 99%' }]} />
      </Panel>
    </>
  )
}

/** Поиск актива по тикеру/названию + фильтр по классу (дополняет выпадающий список в параметрах). */
function AssetPicker({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState(''), [g, setG] = useState<AssetGroup | 'all'>('all')
  const ql = q.trim().toLowerCase()
  const list = REGISTRY.filter((a) => (g === 'all' || a.group === g) && (!ql || a.name.toLowerCase().includes(ql) || a.ticker.toLowerCase().includes(ql) || a.id.includes(ql)))
  const groups = (['all', 'stock', 'crypto', 'commodity', 'index', 'bond'] as const)
  return (
    <div className="rounded-[6px] border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="⌕  Тикер или название: NVDA, золото, sol…" aria-label="Поиск актива"
          className="num w-full max-w-[300px] rounded-[4px] border border-line bg-bg px-2.5 py-1.5 text-[12px] outline-none placeholder:text-fg-3 focus:border-accent"
          onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) onPick(list[0].id) }} />
        <div className="flex flex-wrap gap-1">
          {groups.map((k) => (
            <button key={k} type="button" onClick={() => setG(k)} className={'cursor-pointer rounded-[4px] border px-2.5 py-1 text-[11.5px] ' + (g === k ? 'border-accent text-fg' : 'border-line text-fg-2 hover:border-fg-3')}>
              {k === 'all' ? 'Все' : GROUP_LABEL[k]} <span className="num text-fg-3">{k === 'all' ? REGISTRY.length : REGISTRY.filter((a) => a.group === k).length}</span>
            </button>
          ))}
        </div>
        <a href={'#/analyze/' + value} className="ml-auto rounded-[4px] bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-fg hover:brightness-110">Анализ: вход, TP и SL</a>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5 sm:max-h-[92px] sm:overflow-y-auto sm:overscroll-contain">
        {list.map((a) => (
          <button key={a.id} type="button" onClick={() => onPick(a.id)} title={a.cls}
            className={'num cursor-pointer rounded-[3px] border px-2 py-0.5 text-[11px] ' + (a.id === value ? 'border-accent bg-accent/15 text-fg' : 'border-line text-fg-2 hover:border-fg-3 hover:text-fg')}>
            {a.ticker.split(' ')[0]} <span className="font-sans text-fg-3">{a.name}</span>
          </button>
        ))}
        {!list.length && <span className="text-[12px] text-fg-3">Ничего не найдено</span>}
      </div>
    </div>
  )
}

/** Ключевые слова актива для проверки «актив в заголовке». */
const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const newsKw = (id: string, name: string) => NEWS_TARGETS.find((t) => t.asset === id)?.kw
  ?? new RegExp(`\\b(${[name.split(/[ (]/)[0], assetById(id)?.ticker.split(' ')[0] ?? ''].filter(Boolean).map(escRe).join('|')})\\b`, 'i')

function AssetNews({ id, name }: { id: string; name: string }) {
  const news = useNews()
  const target = NEWS_TARGETS.find((t) => t.asset === id)
  useEffect(() => { if (!news.running) ensureAssetNews(id, target?.q ?? assetById(id)?.q ?? name) }, [id, news.running]) // eslint-disable-line react-hooks/exhaustive-deps
  const [more, setMore] = useState(false)
  const all = news.items.filter((n) => n.asset === id), items = all.slice(0, more ? 60 : 10)
  const scanning = news.running && (!target || NEWS_TARGETS.indexOf(target) >= news.done)
  return (
    <Panel title={`Новости · ${name}`} actions={<span className="num text-[10.5px] tracking-[0.1em] text-fg-3">{scanning ? 'СКАНИРОВАНИЕ…' : `${all.length} · YAHOO · GDELT · HN`}</span>}>
      {items.length ? (
        <ul className="divide-y divide-line">
          {items.map((n, i) => (
            <li key={i}><a href={n.url} target="_blank" rel="noopener noreferrer" className="flex items-baseline gap-3 py-2 text-[13px] hover:text-accent">
              <span className="num w-12 flex-none text-[11px] text-fg-3">{timeAgo(n.time)}</span>
              <span className="min-w-0 flex-1">{n.title}{n.summary && <span className="mt-0.5 block text-[11.5px] text-fg-3">{n.summary}</span>}</span>
              <span className="num hidden flex-none text-[11px] text-fg-3 sm:inline">{n.source}</span>
            </a></li>
          ))}
          {all.length > 10 && <li><button type="button" onClick={() => setMore(!more)} className="py-2 text-[12px] text-accent hover:underline">{more ? 'Свернуть' : `Показать все ${all.length}`}</button></li>}
        </ul>
      ) : (
        <div className="py-2 text-[12.5px] text-fg-3">{scanning ? 'Сканер ещё обходит источники — новости появятся здесь автоматически.' : 'Свежих новостей по активу не найдено (или источники недоступны).'}</div>
      )}
    </Panel>
  )
}

export const model = defineModel<P>({
  id: 'asset-analysis',
  name: 'Анализ актива',
  category: 'terminal',
  type: 'stochastic',
  View,
  order: 3,
  summary: `${REGISTRY.length} активов на реальных данных (Yahoo Finance, Binance):` + ' NVIDIA, Apple, Microsoft, Tesla, Palantir, Meta, Amazon, Google, AMD, Coca-Cola, BTC, ETH, SOL, TON, золото, серебро, SPY, QQQ и другие. Свечи, SMA/RSI/MACD/Боллинджер, фундаментал и аналитики, funding и страх/жадность, сводная оценка, свежие новости по активу, факторные экспозиции, доходность, Sharpe/Sortino, просадки, бета и альфа к рынку, кластеры волатильности, толстые хвосты и 3D-прогноз распределения цены.',
  paramsSchema: [
    { key: 'mode', label: 'Режим данных', kind: 'select', default: 'real', options: [{ value: 'real', label: 'Реальные данные (Yahoo / Binance)' }, { value: 'demo', label: 'Демо (синтетика, как раньше)' }] },
    { key: 'profile', label: 'Актив', kind: 'select', default: 'nvda', options: Object.entries(PROFILES).map(([value, v]) => ({ value, label: v.name })) },
    { key: 'years', label: 'История для метрик, лет', kind: 'number', min: 1, max: 10, step: 1, default: 5 },
    { key: 'horizon', label: 'Горизонт прогноза, дней', kind: 'number', min: 20, max: 504, step: 1, default: 252 },
    { key: 'method', label: 'Метод прогноза', kind: 'select', default: 'bootstrap', options: [{ value: 'bootstrap', label: 'бутстреп истории' }, { value: 'gbm', label: 'GBM (нормальные доходности)' }] },
    { key: 'rf', label: 'Безрисковая ставка', kind: 'number', min: 0, max: 0.08, step: 0.0025, default: 0.04 },
    { key: 'seed', label: 'Seed (сценарий истории)', kind: 'number', min: 1, max: 9999, step: 1, default: 21 },
  ],
  presets: [
    { name: 'NVIDIA', params: { profile: 'nvda', years: 5, horizon: 252 }, note: 'Высокая бета и экспозиция к AI-фактору' },
    { name: 'Solana', params: { profile: 'sol', years: 3, horizon: 252 }, note: 'Нажмите «Реальные цены · Binance» для настоящей истории' },
    { name: 'Золото', params: { profile: 'gold', years: 5, horizon: 252 }, note: '«Реальные цены» — токен PAXG (1 унция золота) с Binance' },
    { name: 'Coca-Cola', params: { profile: 'ko', years: 10, horizon: 252 }, note: 'Защитная бумага: низкая бета, неглубокие просадки' },
  ],
  explanation: {
    what: '**Режим «Реальные данные» (по умолчанию):** 10 лет дневных свечей из Yahoo Finance (файлы обновляет GitHub Actions каждый торговый день) и Binance для крипты; свечной график с SMA/EMA, RSI, MACD, полосами Боллинджера, ATR и уровнями; фундаментал и аналитики (акции), funding, открытый интерес и индекс страха/жадности (крипта), относительная сила, сводная оценка и проверка новостей реальным движением цены. Ниже — описание режима «Демо».\n\nТак аналитик фонда смотрит на любой актив. Для BTC, ETH и SOL кнопка «Реальные цены» загружает настоящие дневные цены за ~1000 дней с Binance (бенчмарк — BTC). Для акций можно загрузить CSV с Yahoo Finance; без данных используется откалиброванная модель: рынок с **кластерами волатильности** (GARCH), актив = альфа + бета·рынок + собственный шум со **скачками**. По истории считаются стандартные метрики риска и доходности, а прогноз строится Монте-Карло: 4 000 будущих траекторий бутстрепом реальных дней истории — так сохраняются толстые хвосты.',
    formulas: [
      { tex: 'r_t = \\alpha + \\beta\\, r^{M}_t + \\varepsilon_t,\\qquad \\sigma_t^2 = \\omega + a\\,r_{t-1}^2 + b\\,\\sigma_{t-1}^2', caption: 'Однофакторная модель + GARCH(1,1)' },
      { tex: '\\text{Sharpe} = \\frac{\\bar r - r_f}{\\sigma},\\quad \\text{Sortino} = \\frac{\\bar r - r_f}{\\sigma_{-}},\\quad \\text{Calmar} = \\frac{CAGR}{|MDD|}' },
      { tex: '\\beta = \\frac{\\operatorname{Cov}(r, r^M)}{\\operatorname{Var}(r^M)}', caption: 'Бета к рынку (оценка МНК)' },
    ],
    watch: 'Сравните гистограмму с нормальной кривой: пик выше, хвосты толще (эксцесс > 0) — нормальный VaR занижает риск. На графике волатильности видны кластеры: спокойные периоды сменяются бурными. В 3D-прогнозе распределение цены со временем расползается и становится скошенным вправо — свойство логнормальности. Смените seed: та же модель даёт очень разные истории — урок о шуме в бэктестах.',
    applications: 'Equity research и due diligence, отбор активов в портфель, риск-лимиты, отчёты для инвесткомитета, оценка стратегий и фондов (factsheet), страхование и ALM.',
  },
  preview(ctx, w, h, color, fg) {
    const r = makeRng(4); let y = h * 0.6, m = h * 0.6
    ctx.lineWidth = 1.5; const pa: number[][] = [], pm: number[][] = []
    for (let x = 0; x <= w; x += 3) { const z = r.normal(); y -= 0.25 + z * 3.2; m -= 0.15 + z * 1.6; pa.push([x, y]); pm.push([x, m]) }
    for (const [pts, c] of [[pm, fg], [pa, color]] as const) { ctx.strokeStyle = c; ctx.beginPath(); pts.forEach(([x, yy], i) => (i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy))); ctx.stroke() }
  },
})
