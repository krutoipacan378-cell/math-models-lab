import { useMemo, useRef } from 'react'
import { Surface3D } from '../../components/Surface3D'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Legend, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart } from '../../components/charts'
import { CanvasPlot, Histogram } from '../../components/CanvasCharts'
import { normCdf, normInv } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = { S0: number; mu: number; sigma: number; T: number; steps: number; iterations: number; seed: number }

export const lognormPdf = (x: number, m: number, s: number) => (x <= 0 ? 0 : Math.exp(-((Math.log(x) - m) ** 2) / (2 * s * s)) / (x * s * Math.sqrt(2 * Math.PI)))

function View({ params: p }: ViewProps<P>) {
  const paths = useRef<number[][]>([])
  const sim = useSim('gbm', { S0: p.S0, mu: p.mu, sigma: p.sigma, T: p.T, steps: p.steps, seed: p.seed }, p.iterations, (s: any) => paths.current.push(...s.newPaths))
  if (sim.status === 'idle' && paths.current.length) paths.current = []
  const s = sim.snap
  const m = Math.log(p.S0) + (p.mu - 0.5 * p.sigma ** 2) * p.T, sd = p.sigma * Math.sqrt(p.T)
  const exactMean = p.S0 * Math.exp(p.mu * p.T)
  const q = (t: number, z: number) => p.S0 * Math.exp((p.mu - 0.5 * p.sigma ** 2) * t + z * p.sigma * Math.sqrt(t))
  const ymax = q(p.T, 2.6) * 1.05
  const dens = useMemo(() => {
    const xs = Array.from({ length: 40 }, (_, i) => (ymax * (i + 0.5)) / 40), ts = Array.from({ length: 24 }, (_, j) => (p.T * (j + 4)) / 27)
    return { xs, ts, z: ts.map((t) => xs.map((x) => lognormPdf(x, Math.log(p.S0) + (p.mu - 0.5 * p.sigma ** 2) * t, p.sigma * Math.sqrt(t)))) }
  }, [p.S0, p.mu, p.sigma, p.T, ymax])
  const overlay = s ? s.hist.map((b: any) => ({ x: b.x, y: lognormPdf(b.x, m, sd) })) : undefined
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ n: h.n, mean_ST: h.est, ci_low: h.lo, ci_high: h.hi, exact: exactMean }))} />} /></Panel>
      <StatsCard items={[
        { label: <>E[S<sub>T</sub>], Монте-Карло</>, value: s ? fmt(s.mean, 4) : '—', hint: s ? `± ${fmt(s.half, 3)}` : undefined, tone: 'accent' },
        { label: <>E[S<sub>T</sub>], точно</>, value: fmt(exactMean, 4), hint: <>S₀·e<sup>μT</sup></> },
        { label: <>Медиана S<sub>T</sub></>, value: s ? fmt(s.q50, 4) : '—', hint: `точно ${fmt(Math.exp(m), 4)}` },
        { label: '90% диапазон', value: s ? `${fmt(s.q05, 3)} … ${fmt(s.q95, 3)}` : '—', hint: `точно ${fmt(q(p.T, normInv(0.05)), 3)} … ${fmt(q(p.T, normInv(0.95)), 3)}` },
        { label: <>P(S<sub>T</sub> &lt; S₀)</>, value: s ? pct(s.pLoss) : '—', hint: `точно ${pct(normCdf(-(p.mu - 0.5 * p.sigma ** 2) * Math.sqrt(p.T) / p.sigma))}` },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Веер траекторий">
          <div className="mb-1"><Legend items={[{ label: 'траектории (до 120)', color: 'var(--model)' }, { label: <>среднее S₀e<sup>μt</sup></>, color: 'var(--fg)' }, { label: 'медиана и 5% / 95% квантили', color: 'var(--fg-2)', dash: true }]} /></div>
          <CanvasPlot view={{ x0: 0, x1: p.T, y0: 0, y1: ymax }} height={340} xLabel="t, лет" yLabel="цена" deps={[sim.done, p]}
            draw={(ctx, sc, pal) => {
              ctx.lineWidth = 1
              for (const path of paths.current) {
                ctx.strokeStyle = pal.model; ctx.globalAlpha = 0.28; ctx.beginPath()
                path.forEach((v, i) => { const x = sc.sx((i / p.steps) * p.T), y = sc.sy(v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y) }); ctx.stroke()
              }
              ctx.globalAlpha = 1
              const curve = (f: (t: number) => number, color: string, dash: number[]) => {
                ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash); ctx.beginPath()
                for (let i = 0; i <= 100; i++) { const t = (i / 100) * p.T; i ? ctx.lineTo(sc.sx(t), sc.sy(f(t))) : ctx.moveTo(sc.sx(t), sc.sy(f(t))) }
                ctx.stroke(); ctx.setLineDash([])
              }
              curve((t) => q(t, normInv(0.05)), pal.fg2, [5, 4]); curve((t) => q(t, normInv(0.95)), pal.fg2, [5, 4]); curve((t) => q(t, 0), pal.fg2, [2, 3])
              ctx.shadowColor = pal.surface; ctx.shadowBlur = 6
              curve((t) => p.S0 * Math.exp(p.mu * t), pal.fg, []); ctx.shadowBlur = 0
            }} />
        </Panel>
        <Panel title="Распределение финальной цены">
          <Histogram bins={s?.hist ?? []} height={340} overlay={overlay} overlayLabel="логнормальная плотность" xLabel="цена в момент T" refLines={[{ v: p.S0, label: 'S₀' }]} />
        </Panel>
      </div>
      <Panel title="Сходимость среднего"><ConvergenceChart history={s?.history ?? []} exact={exactMean} label="средняя цена" height={200} /></Panel>
      <Panel title="Плотность цены во времени · 3D (точное логнормальное решение)">
        <Surface3D xs={dens.xs} ys={dens.ts} z={dens.z} height={420} xLabel="цена S" yLabel="время t, лет" zLabel="плотность" xFmt={(v) => fmt(v, 3)} yFmt={(v) => fmt(v, 2)} zFmt={(v) => fmt(v, 3)} />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'gbm',
  name: 'Геометрическое броуновское движение',
  category: 'finance',
  type: 'stochastic',
  View,
  order: 1,
  summary: 'Базовая модель цены акции: логарифм цены — броуновское движение со сносом. Веер траекторий и логнормальное распределение.',
  paramsSchema: [
    { key: 'S0', label: 'S₀ — начальная цена', kind: 'number', min: 1, max: 500, step: 1, default: 100 },
    { key: 'mu', label: 'μ — доходность (год.)', kind: 'number', min: -0.5, max: 0.5, step: 0.01, default: 0.08 },
    { key: 'sigma', label: 'σ — волатильность (год.)', kind: 'number', min: 0.01, max: 1.2, step: 0.01, default: 0.25 },
    { key: 'T', label: 'T — горизонт (лет)', kind: 'number', min: 0.1, max: 10, step: 0.1, default: 1 },
    { key: 'steps', label: 'Шагов на траекторию', kind: 'number', min: 10, max: 1000, step: 1, integer: true, default: 252 },
    { key: 'iterations', label: 'Траекторий', kind: 'number', min: 1000, max: 1000000, default: 20000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 17, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Индекс акций', params: { S0: 100, mu: 0.08, sigma: 0.18, T: 1 } },
    { name: 'Криптовалюта', params: { S0: 100, mu: 0.3, sigma: 0.9, T: 2 }, note: 'Среднее растёт, а медиана падает: σ²/2 > μ' },
    { name: 'Долгий горизонт', params: { S0: 100, mu: 0.07, sigma: 0.2, T: 10, steps: 120 } },
  ],
  exactAnswer: (p) => p.S0 * Math.exp(p.mu * p.T),
  explanation: {
    what: 'В модели ГБД относительные изменения цены случайны и независимы: за малое время $dt$ цена меняется на $\\mu\\,dt$ плюс шум с дисперсией $\\sigma^2 dt$. Логарифм цены — обычное броуновское движение со сносом, поэтому $S_T$ имеет **логнормальное** распределение: цена никогда не становится отрицательной, а правый хвост длинный.\n\nСимулируем точно (без ошибки дискретизации), прибавляя к логарифму нормальные приращения.',
    formulas: [
      { tex: 'dS_t = \\mu S_t\\,dt + \\sigma S_t\\,dW_t' },
      { tex: 'S_T = S_0 \\exp\\!\\Big(\\big(\\mu - \\tfrac{\\sigma^2}{2}\\big)T + \\sigma\\sqrt T\\,Z\\Big),\\quad Z\\sim\\mathcal N(0,1)' },
      { tex: '\\mathbb E[S_T] = S_0 e^{\\mu T},\\qquad \\operatorname{med}(S_T) = S_0 e^{(\\mu - \\sigma^2/2)T}' },
    ],
    watch: 'Среднее (сплошная линия) всегда выше медианы: его тянут вверх редкие очень удачные траектории. В пресете «Криптовалюта» медиана даже падает, хотя среднее растёт, — большинство инвесторов теряют, а среднее держится на немногих. Веер расширяется как $\\sqrt t$.',
    applications: 'Основа модели Блэка–Шоулза, симуляции портфелей и пенсионных накоплений, оценка риска (VaR), моделирование цен сырья и валют. В реальности у доходностей более тяжёлые хвосты и кластеры волатильности — это учитывают модели GARCH и стохастической волатильности.',
  },
  preview(ctx, w, h, color, fg) {
    let a = 5; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    for (let k = 0; k < 14; k++) {
      let x = 0; ctx.strokeStyle = k % 3 ? color : fg; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(0, h / 2)
      for (let i = 1; i <= 60; i++) { const z = Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.283 * r()); x += 0.004 + 0.06 * z; ctx.lineTo((i / 60) * w, h / 2 - Math.exp(x) * 18 + 18) }
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  },
})
