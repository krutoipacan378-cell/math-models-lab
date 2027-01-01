import { defineModel, type ViewProps } from '../types'
import { useSim, useTask } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart, LineChartBox } from '../../components/charts'
import { Histogram } from '../../components/CanvasCharts'
import { normPdf } from '../../lib/stats'
import { fmt } from '../../lib/format'

type P = { theta: number; mu: number; sigma: number; x0: number; T: number; n: number; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  const args = { theta: p.theta, mu: p.mu, sigma: p.sigma, x0: p.x0, T: p.T, n: p.n, seed: p.seed }
  const { result: r } = useTask<any>('ou.path', args)
  const sim = useSim('ou.estimates', args, p.iterations)
  const s = sim.snap
  const statSd = p.sigma / Math.sqrt(2 * p.theta)
  const e = r?.est
  const overlay = r ? r.hist.map((b: any) => ({ x: b.x, y: normPdf(b.x, p.mu, statSd) })) : undefined
  return (
    <>
      <StatsCard items={[
        { label: 'θ̂ (скорость возврата)', value: e ? fmt(e.theta, 4) : '—', hint: `истинное ${p.theta}`, tone: 'accent' },
        { label: 'μ̂ (долгоср. среднее)', value: e ? fmt(e.mu, 4) : '—', hint: `истинное ${p.mu}` },
        { label: 'σ̂', value: e ? fmt(e.sigma, 4) : '—', hint: `истинное ${p.sigma}` },
        { label: 'Период полураспада', value: fmt(Math.log(2) / p.theta, 3), hint: e ? `оценка ${fmt(e.halfLife, 3)}` : undefined },
        { label: 'Стационарное σ', value: fmt(statSd, 4), hint: 'σ/√(2θ)' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Траектория OU против ГБД с теми же шоками" actions={<CsvButton rows={() => r?.rows ?? []} />}>
          <LineChartBox data={r?.rows ?? []} x="t" height={300} xLabel="t" series={[{ key: 'ou', name: 'OU (возврат к среднему)', width: 1.5 }, { key: 'gbm', name: 'ГБД (без возврата)', width: 1.5 }]}
            refY={[{ v: p.mu, label: 'μ' }, { v: p.mu + 2 * statSd, color: 'var(--fg-3)' }, { v: p.mu - 2 * statSd, color: 'var(--fg-3)' }]} />
        </Panel>
        <Panel title="Распределение значений OU">
          <Histogram bins={r?.hist ?? []} height={300} overlay={overlay} overlayLabel="𝒩(μ, σ²/2θ)" refLines={[{ v: p.mu, label: 'μ' }]} />
        </Panel>
      </div>
      <Panel title="Насколько точно оцениваются параметры? (много независимых рядов)">
        <RunControls sim={sim} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ n: h.n, mean_theta_hat: h.est, true_theta: p.theta }))} />} />
        <div className="mt-3"><StatsCard items={[
          { label: 'Среднее θ̂', value: s ? fmt(s.theta, 4) : '—', hint: s ? `смещение ${fmt(s.theta - p.theta, 3)}` : undefined, tone: 'accent' },
          { label: 'Разброс θ̂ (sd)', value: s ? fmt(s.thetaSd, 4) : '—' },
          { label: 'Среднее μ̂', value: s ? fmt(s.mu, 4) : '—', hint: s ? `sd ${fmt(s.muSd, 3)}` : undefined },
          { label: 'Среднее σ̂', value: s ? fmt(s.sigma, 4) : '—' },
        ]} /></div>
        <div className="mt-3 grid gap-4 lg:grid-cols-3">
          <div><div className="mb-1 text-[13px] text-fg-3">Распределение θ̂</div><Histogram bins={s?.hTheta ?? []} height={200} refLines={[{ v: p.theta, label: 'θ' }]} /></div>
          <div><div className="mb-1 text-[13px] text-fg-3">Распределение μ̂</div><Histogram bins={s?.hMu ?? []} height={200} refLines={[{ v: p.mu, label: 'μ' }]} color="var(--s3)" /></div>
          <div><div className="mb-1 text-[13px] text-fg-3">Среднее θ̂ vs истинное θ</div><ConvergenceChart history={s?.history ?? []} exact={p.theta} height={176} label="среднее θ̂" /></div>
        </div>
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'ornstein-uhlenbeck',
  name: 'Орнштейн–Уленбек (возврат к среднему)',
  category: 'finance',
  type: 'stochastic',
  View,
  order: 3,
  summary: 'Процесс, который «притягивается» к долгосрочному среднему: ставки, спреды, волатильность. Сравнение с ГБД и оценка параметров по ряду.',
  paramsSchema: [
    { key: 'theta', label: 'θ — скорость возврата', kind: 'number', min: 0.05, max: 10, step: 0.05, default: 2 },
    { key: 'mu', label: 'μ — долгосрочное среднее', kind: 'number', min: -5, max: 10, step: 0.1, default: 1 },
    { key: 'sigma', label: 'σ — волатильность', kind: 'number', min: 0.01, max: 2, step: 0.01, default: 0.3 },
    { key: 'x0', label: 'x₀ — старт', kind: 'number', min: -5, max: 10, step: 0.1, default: 2 },
    { key: 'T', label: 'T — длина ряда', kind: 'number', min: 1, max: 50, step: 1, default: 10 },
    { key: 'n', label: 'Наблюдений в ряду', kind: 'number', min: 50, max: 5000, step: 10, integer: true, default: 1000 },
    { key: 'iterations', label: 'Рядов для оценки', kind: 'number', min: 100, max: 100000, default: 2000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 8, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Процентная ставка', params: { theta: 0.5, mu: 0.04, sigma: 0.01, x0: 0.06, T: 20, n: 1000 }, note: 'Модель Васичека' },
    { name: 'Парный трейдинг', params: { theta: 8, mu: 0, sigma: 0.5, x0: 0.6, T: 5, n: 1250 }, note: 'Спред быстро возвращается к нулю' },
    { name: 'Слабый возврат', params: { theta: 0.2, mu: 1, sigma: 0.3, x0: 2, T: 10, n: 1000 }, note: 'θ оценивается с большим смещением вверх' },
  ],
  explanation: {
    what: 'Процесс Орнштейна–Уленбека — броуновское движение с «пружиной»: чем дальше $X_t$ от среднего $\\mu$, тем сильнее его тянет обратно. В отличие от ГБД, дисперсия не растёт бесконечно, а выходит на стационарный уровень.\n\nПараметры оцениваются через регрессию AR(1): дискретный OU — это авторегрессия $x_{t+1} = a + b x_t + \\varepsilon$, где $b = e^{-\\theta\\Delta t}$.',
    formulas: [
      { tex: 'dX_t = \\theta(\\mu - X_t)\\,dt + \\sigma\\,dW_t' },
      { tex: 'X_{t+\\Delta} = \\mu + (X_t-\\mu)e^{-\\theta\\Delta} + \\sigma\\sqrt{\\tfrac{1-e^{-2\\theta\\Delta}}{2\\theta}}\\,Z', caption: 'Точная дискретизация' },
      { tex: '\\hat\\theta = -\\frac{\\ln \\hat b}{\\Delta},\\quad \\hat\\mu = \\frac{\\hat a}{1-\\hat b},\\quad t_{1/2} = \\frac{\\ln 2}{\\theta}' },
      { tex: 'X_\\infty \\sim \\mathcal N\\!\\left(\\mu,\\; \\frac{\\sigma^2}{2\\theta}\\right)' },
    ],
    watch: 'OU колеблется внутри полосы $\\mu \\pm 2\\sigma/\\sqrt{2\\theta}$ (серые линии), а ГБД с теми же шоками уходит куда угодно. Нижний блок показывает важный практический факт: $\\hat\\mu$ оценивается хорошо, а скорость возврата $\\hat\\theta$ — плохо и со смещением вверх, если ряд короче нескольких периодов полураспада.',
    applications: 'Модели процентных ставок (Васичек, Халл–Уайт), парный трейдинг и статистический арбитраж, модели волатильности (Хестон), цены на сырьё и электроэнергию, физика (скорость броуновской частицы с трением).',
  },
  preview(ctx, w, h, color, fg) {
    let a = 12; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    ctx.strokeStyle = fg; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke(); ctx.setLineDash([])
    let x = -1; ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath()
    for (let i = 0; i <= 200; i++) { x += -0.08 * x + 0.12 * (r() + r() + r() - 1.5); const X = (i / 200) * w, Y = h / 2 - x * h * 0.35; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
    ctx.stroke()
  },
})
