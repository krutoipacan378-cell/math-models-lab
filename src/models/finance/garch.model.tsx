import { useMemo, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { assetById } from '../../lib/assets'
import { fmtDate, useSeries, type Series } from '../../lib/marketData'
import { periodsPerYear, shiftDate } from '../../lib/ta'
import { FONT } from '../../lib/font'
import { niceTicks, useCanvas, withAlpha } from '../../hooks/useCanvas'
import { usePalette } from '../../hooks/useTheme'
import { Marks } from '../../components/CanvasCharts'
import { LineChartBox } from '../../components/charts'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { logReturns, type Garch } from '../../quant/engine'
import { assetOptions } from '../terminal/backtest.model'
import { Wait } from '../terminal/parts'
import { fmt, int, pct } from '../../lib/format'
import { acf, ahead, gain, halfLife, params as fit, path, type Path } from './garchCalc'

type P = { asset: string; years: number; mode: string; alpha: number; beta: number; nu: number; H: number }

/** Доходности столбиками и коридор ±2σ, который модель знала до начала дня. */
function Band({ t, r, p, mu }: { t: string[]; r: Float64Array; p: Path; mu: number }) {
  const pal = usePalette(), [on, setOn] = useState<number | null>(null), n = r.length, L = 52, B = 26
  const m = useMemo(() => Math.max(...r.map(Math.abs), ...p.sd.map((s) => 2 * s)) * 1.06, [r, p])
  const { ref, size } = useCanvas((ctx, w, h) => {
    const X = (i: number) => L + ((i + 0.5) / n) * (w - L - 4), Y = (v: number) => ((1 - v / m) / 2) * (h - B)
    ctx.clearRect(0, 0, w, h); ctx.font = '13px ' + FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; ctx.lineWidth = 1
    for (const q of niceTicks(-m, m, 6)) { if (Y(q) < 8) continue; ctx.strokeStyle = pal.grid; ctx.beginPath(); ctx.moveTo(L, Y(q)); ctx.lineTo(w, Y(q)); ctx.stroke(); ctx.fillStyle = pal.fg3; ctx.fillText(pct(q, 0), L - 8, Y(q)) }
    const k = Math.max(1, Math.floor(n / Math.max(2, Math.floor((w - L) / 92)))); ctx.textAlign = 'left'
    for (let i = 0; i < n - k / 2; i += k) ctx.fillText(new Date(t[i]).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(' г.', ''), X(i), h - 9)
    ctx.beginPath(); for (let i = 0; i < n; i++) ctx.lineTo(X(i), Y(mu + 2 * p.sd[i])); for (let i = n - 1; i >= 0; i--) ctx.lineTo(X(i), Y(mu - 2 * p.sd[i])); ctx.fillStyle = withAlpha(pal.model, 0.2); ctx.fill()
    for (let i = 0; i < n; i++) { const out = Math.abs(p.z[i]) > 2; ctx.strokeStyle = out ? pal.warn : pal.market; ctx.globalAlpha = out ? 1 : 0.62; ctx.lineWidth = Math.max(1, Math.min(4, ((w - L) / n) * 0.7)); ctx.beginPath(); ctx.moveTo(X(i), Y(0)); ctx.lineTo(X(i), Y(r[i])); ctx.stroke() }
    ctx.globalAlpha = 1; ctx.strokeStyle = pal.model; ctx.lineWidth = 1.5
    for (const s of [2, -2]) { ctx.beginPath(); for (let i = 0; i < n; i++) ctx.lineTo(X(i), Y(mu + s * p.sd[i])); ctx.stroke() }
    if (on !== null) { ctx.strokeStyle = pal.fg3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(on), 0); ctx.lineTo(X(on), h - B); ctx.stroke() }
  }, [t, r, p, mu, pal, on, m])
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <Marks items={[{ label: 'доходность дня', color: 'var(--market)', kind: 'bar' }, { label: 'вышла за коридор', color: 'var(--warn)', kind: 'bar' }, { label: 'коридор ±2σ', color: 'var(--accent)', kind: 'band' }]} />
        <p className="num mb-2 min-h-[21px] text-[14px] text-fg-2" aria-live="polite">{on !== null && <>{fmtDate(t[on])}: {pct(r[on], 2)}, σ на день {pct(p.sd[on], 2)}</>}</p>
      </div>
      <canvas ref={ref} className="block w-full" style={{ height: 'clamp(260px, 38vh, 380px)' }} role="img" aria-label="Дневные доходности и коридор волатильности GARCH"
        onPointerLeave={() => setOn(null)} onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(), i = Math.floor(((e.clientX - b.left - L) / (size.w - L - 4)) * n); setOn(i >= 0 && i < n ? i : null) }} />
    </div>
  )
}

/** Память волатильности: автокорреляция |r| до модели и после деления на σ. */
function Memory({ a, b, lim }: { a: number[]; b: number[]; lim: number }) {
  const data = useMemo(() => a.map((v, i) => ({ lag: i + 1, a: v, b: b[i] })), [a, b])
  return <LineChartBox data={data} x="lag" height={290} xLabel="на сколько дней сдвиг" refY={[{ v: lim, label: 'граница шума' }, { v: -lim, label: '' }]} series={[{ key: 'a', name: 'до модели', color: 'var(--market)', width: 2 }, { key: 'b', name: 'после модели', color: 'var(--accent)', width: 2 }]} />
}

function Body({ s, p }: { s: Series; p: P }) {
  const from = shiftDate(s.last, 0, 0, -p.years), i0 = Math.max(0, s.t.findIndex((d) => d >= from))
  const r = useMemo(() => logReturns(s.c.slice(i0)), [s, i0]), t = useMemo(() => s.t.slice(i0 + 1), [s, i0]), ppy = periodsPerYear(s)
  const auto = p.mode === 'fit', bad = !auto && p.alpha + p.beta >= 0.9995
  const g = useMemo<Garch | null>(() => (r.length < 250 || bad ? null : fit(r, auto ? undefined : { alpha: p.alpha, beta: p.beta, nu: p.nu })), [r, auto, bad, auto ? 0 : p.alpha, auto ? 0 : p.beta, auto ? 0 : p.nu]) // eslint-disable-line react-hooks/exhaustive-deps
  const k = useMemo(() => { if (!g) return null; const q = path(r, g); return { q, gain: gain(r, g), a: acf(r.map(Math.abs), 30), b: acf(q.z.map(Math.abs), 30) } }, [r, g])
  const yr = (v: number) => Math.sqrt(v * ppy), term = useMemo(() => (g && k ? Array.from({ length: p.H }, (_, i) => ({ h: i + 1, v: Math.sqrt(ahead(g, k.q, i + 1) * ppy) * 100 })) : []), [g, k, p.H, ppy])
  if (bad) return <Note tone="error">α + β должно быть меньше 1, иначе волатильность не возвращается к среднему уровню.</Note>
  if (!g || !k) return <Note tone="warn">Мало истории: {r.length} дней, а для подбора нужно не меньше 250.</Note>
  const now = yr(k.q.next), long = yr(k.q.long), hl = halfLife(g)
  return (
    <>
      <StatsCard items={[
        { label: 'Волатильность завтра', value: pct(now, 1), hint: 'в пересчёте на год', tone: 'accent' },
        { label: 'Обычный уровень', value: pct(long, 1), hint: now > long * 1.05 ? 'сейчас нервнее обычного' : now < long * 0.95 ? 'сейчас спокойнее обычного' : 'сейчас как обычно' },
        { label: 'α и β', value: `${g.alpha.toFixed(2)} и ${g.beta.toFixed(2)}`, hint: `вместе ${(g.alpha + g.beta).toFixed(4)}` },
        { label: 'Всплеск гаснет вдвое', value: hl > 999 ? '> 999 дн.' : `${hl < 10 ? hl.toFixed(1) : int(hl)} дн.`, hint: 'период полураспада' },
        { label: 'Дней за ±2σ', value: pct(k.q.out, 1), hint: `хвосты: ν = ${g.nu.toFixed(1)}` },
      ]} />
      <Panel title={`${assetById(s.id)?.name ?? s.id}: доходности и коридор`} actions={<CsvButton rows={() => t.map((d, i) => ({ date: d, log_return: r[i], sigma_day: k.q.sd[i], z: k.q.z[i] }))} />}>
        <Band t={t} r={r} p={k.q} mu={g.mu} />
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Что дальше с волатильностью">
          <LineChartBox data={term} x="h" height={290} xLabel="дней вперёд" yLabel="% в год" yDomain={['auto', 'auto']} refY={[{ v: long * 100, label: 'обычный уровень' }]} series={[{ key: 'v', name: 'ожидаемая волатильность', color: 'var(--accent)', width: 2.5 }]} />
        </Panel>
        <Panel title="Память размера движений"><Memory a={k.a} b={k.b} lim={1.96 / Math.sqrt(r.length)} /></Panel>
      </div>
      <p className="tm-src">{k.gain > 0 ? `Логарифм правдоподобия выше, чем у постоянной волатильности, на ${fmt(k.gain, 1)}.` : `Логарифм правдоподобия ниже, чем у постоянной волатильности, на ${fmt(-k.gain, 1)}: с такими параметрами модель хуже.`} Сравнение на той же истории, где {auto ? 'подобраны параметры' : 'взят обычный уровень'}, поэтому это не проверка прогноза. Проверка на новых данных: <a className="text-accent" href="#/check">раздел «Проверка»</a>. Источник: {s.source.split(' (')[0]}, {fmtDate(t[0])} – {fmtDate(s.last)}, {int(r.length)} дней.</p>
    </>
  )
}
function View({ params: p }: ViewProps<P>) {
  const S = useSeries(p.asset)
  return <div className="tm">{S.data ? <Body s={S.data} p={p} /> : S.loading ? <Wait>Загрузка реальных цен</Wait> : <Note tone="error">Источник недоступен: цены не загрузились.</Note>}</div>
}

const hand = (p: Record<string, unknown>) => p.mode === 'hand'
export const model = defineModel<P>({
  id: 'garch', name: 'GARCH: волатильность с памятью', category: 'finance', type: 'analytic', View, order: 7,
  summary: 'После резкого дня чаще приходит ещё один резкий. GARCH измеряет эту память на реальных ценах и говорит, сколько рынок будет успокаиваться.',
  paramsSchema: [
    { key: 'asset', label: 'Актив', kind: 'select', default: 'btc', options: assetOptions() },
    { key: 'years', label: 'История, лет', kind: 'number', min: 1, max: 10, step: 1, integer: true, default: 3 },
    { key: 'mode', label: 'Параметры модели', kind: 'select', default: 'fit', options: [{ value: 'fit', label: 'Подобрать по истории' }, { value: 'hand', label: 'Задать вручную' }] },
    { key: 'alpha', label: 'α, реакция на удар', kind: 'number', min: 0, max: 0.5, step: 0.005, default: 0.08, showIf: hand },
    { key: 'beta', label: 'β, память', kind: 'number', min: 0, max: 0.99, step: 0.005, default: 0.9, showIf: hand },
    { key: 'nu', label: 'ν, толщина хвостов', kind: 'number', min: 2.5, max: 30, step: 0.5, default: 5, showIf: hand },
    { key: 'H', label: 'Дней вперёд', kind: 'number', min: 10, max: 250, step: 5, integer: true, default: 60 },
  ],
  presets: [
    { name: 'Bitcoin', params: {} },
    { name: 'S&P 500, 10 лет', params: { asset: 'spy', years: 10 }, note: 'Виден март 2020 года' },
    { name: 'NVIDIA', params: { asset: 'nvda', years: 5 } },
    { name: 'Без памяти', params: { mode: 'hand', alpha: 0, beta: 0 }, note: 'Постоянная волатильность для сравнения' },
  ],
  explanation: {
    what: 'Направление завтрашнего дня почти не предсказать, а размер движения частично можно. Дисперсия на завтра складывается из обычного уровня, сегодняшнего удара и вчерашней дисперсии.',
    formulas: [
      { tex: '\\sigma_{t+1}^2 = \\omega + \\alpha\\,(r_t - \\mu)^2 + \\beta\\,\\sigma_t^2', caption: 'дисперсия на следующий день' },
      { tex: '\\bar\\sigma^2 = \\frac{\\omega}{1 - \\alpha - \\beta}', caption: 'обычный уровень' },
      { tex: '\\mathbb{E}\\,\\sigma_{t+h}^2 = \\bar\\sigma^2 + (\\alpha+\\beta)^{h-1}\\left(\\sigma_{t+1}^2 - \\bar\\sigma^2\\right)', caption: 'прогноз на h дней вперёд' },
      { tex: 'h_{1/2} = \\frac{\\ln 0.5}{\\ln(\\alpha + \\beta)}', caption: 'за сколько дней всплеск гаснет вдвое' },
    ],
    watch: 'Коридор расширяется после резких дней и медленно сужается. На графике памяти белая линия должна быть выше границы шума, а голубая внутри неё: значит модель забрала эту память.',
    applications: 'Размер позиции и стопа под текущую волатильность, VaR, цены опционов. В разделе «Прогноз» пути цены строит такая же модель.',
  },
  preview(ctx, w, h, color, fg) {
    let a = 11, v = 1; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647), N = 90, sd: number[] = [], x: number[] = []
    for (let i = 0; i < N; i++) { const z = Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.283 * r()), e = Math.sqrt(v) * z; sd.push(Math.sqrt(v)); x.push(e); v = 0.06 + 0.22 * e * e + 0.72 * v }
    const k = (h * 0.44) / Math.max(...sd.map((s) => 2 * s), ...x.map(Math.abs)), X = (i: number) => ((i + 0.5) / N) * w
    ctx.fillStyle = color; ctx.globalAlpha = 0.25; ctx.beginPath(); sd.forEach((s, i) => ctx.lineTo(X(i), h / 2 - 2 * s * k)); for (let i = N - 1; i >= 0; i--) ctx.lineTo(X(i), h / 2 + 2 * sd[i] * k); ctx.fill()
    ctx.globalAlpha = 0.8; ctx.strokeStyle = fg; ctx.lineWidth = 1.5; x.forEach((e, i) => { ctx.beginPath(); ctx.moveTo(X(i), h / 2); ctx.lineTo(X(i), h / 2 - e * k); ctx.stroke() }); ctx.globalAlpha = 1
  },
})
