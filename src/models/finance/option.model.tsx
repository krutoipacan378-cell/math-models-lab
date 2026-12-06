import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart, LineChartBox } from '../../components/charts'
import { blackScholes, type OptType } from '../../lib/finance'
import { linspace } from '../../lib/stats'
import { fmt } from '../../lib/format'

type P = { type: string; S: number; K: number; r: number; sigma: number; T: number; antithetic: boolean; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  const type = p.type as OptType
  const bs = blackScholes(p.S, p.K, p.r, p.sigma, p.T, type)
  const sim = useSim('option', { S: p.S, K: p.K, r: p.r, sigma: p.sigma, T: p.T, type, antithetic: p.antithetic, seed: p.seed, exact: bs.price }, p.iterations)
  const s = sim.snap
  const grid = linspace(p.K * 0.4, p.K * 1.6, 121).map((S) => { const g = blackScholes(S, p.K, p.r, p.sigma, p.T, type); return { S, price: g.price, payoff: type === 'call' ? Math.max(S - p.K, 0) : Math.max(p.K - S, 0), delta: g.delta, gamma: g.gamma, vega: g.vega } })
  const errData = (s?.err ?? []).map((e: any) => ({ n: e.n, err: Math.max(e.err, 1e-6), ref: (s.sd / Math.sqrt(e.n)) }))
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ n: h.n, mc_price: h.est, ci_low: h.lo, ci_high: h.hi, black_scholes: bs.price }))} />} /></Panel>
      <StatsCard items={[
        { label: 'Цена МК', value: s ? fmt(s.price, 4) : '—', hint: s ? `± ${fmt(s.half, 4)} (95%)` : undefined, tone: 'accent' },
        { label: 'Блэк–Шоулз', value: fmt(bs.price, 4), hint: `d₁ = ${fmt(bs.d1, 3)}, d₂ = ${fmt(bs.d2, 3)}` },
        { label: 'Ошибка', value: s ? fmt(s.price - bs.price, 4) : '—', hint: s ? `${fmt(Math.abs(s.price - bs.price) / s.half * 1.96, 2)} σ` : undefined },
        { label: 'Δ дельта', value: fmt(bs.delta, 4), hint: s ? `МК: ${fmt(s.delta, 4)}` : undefined },
        { label: 'Γ гамма', value: fmt(bs.gamma, 5) },
        { label: 'ν вега', value: fmt(bs.vega, 3), hint: s ? `МК: ${fmt(s.vega, 3)}` : undefined },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Сходимость цены к Блэку–Шоулзу"><ConvergenceChart history={s?.history ?? []} exact={bs.price} label="цена МК" /></Panel>
        <Panel title="Абсолютная ошибка (лог-лог)">
          <LineChartBox data={errData} x="n" logX logY height={240} xLabel="итерации" yDomain={['auto', 'auto']}
            series={[{ key: 'err', name: '|МК − БШ|', width: 1.5 }, { key: 'ref', name: 'σ/√n', dash: true, color: 'var(--s2)' }]} />
        </Panel>
      </div>
      <Panel title="Цена опциона и греки как функции цены актива S" actions={<CsvButton rows={() => grid} />}>
        <div className="grid gap-4 lg:grid-cols-2">
          <div><div className="mb-1 text-[11px] text-fg-3">Цена (сегодня) и выплата при исполнении</div>
            <LineChartBox data={grid} x="S" height={200} series={[{ key: 'price', name: 'цена БШ' }, { key: 'payoff', name: 'выплата', dash: true, color: 'var(--fg-3)' }]} refX={[{ v: p.S, label: 'S', color: 'var(--accent)' }, { v: p.K, label: 'K' }]} /></div>
          <div><div className="mb-1 text-[11px] text-fg-3">Δ — чувствительность к цене</div>
            <LineChartBox data={grid} x="S" height={200} series={[{ key: 'delta', name: 'дельта', color: 'var(--s3)' }]} refX={[{ v: p.S, color: 'var(--accent)' }]} /></div>
          <div><div className="mb-1 text-[11px] text-fg-3">Γ — кривизна (максимум у страйка)</div>
            <LineChartBox data={grid} x="S" height={200} series={[{ key: 'gamma', name: 'гамма', color: 'var(--s7)' }]} refX={[{ v: p.S, color: 'var(--accent)' }]} /></div>
          <div><div className="mb-1 text-[11px] text-fg-3">ν — чувствительность к волатильности</div>
            <LineChartBox data={grid} x="S" height={200} series={[{ key: 'vega', name: 'вега', color: 'var(--s5)' }]} refX={[{ v: p.S, color: 'var(--accent)' }]} /></div>
        </div>
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'option-pricing',
  name: 'Опцион: Монте-Карло vs Блэк–Шоулз',
  category: 'finance',
  type: 'stochastic',
  View,
  order: 2,
  summary: 'Европейский колл/пут: оценка симуляцией в риск-нейтральном мире против точной формулы, ошибка, сходимость и греки.',
  paramsSchema: [
    { key: 'type', label: 'Тип', kind: 'select', default: 'call', options: [{ value: 'call', label: 'Колл (call)' }, { value: 'put', label: 'Пут (put)' }] },
    { key: 'S', label: 'S — цена актива', kind: 'number', min: 10, max: 300, step: 1, default: 100 },
    { key: 'K', label: 'K — страйк', kind: 'number', min: 10, max: 300, step: 1, default: 100 },
    { key: 'r', label: 'r — безрисковая ставка', kind: 'number', min: 0, max: 0.2, step: 0.005, default: 0.05 },
    { key: 'sigma', label: 'σ — волатильность', kind: 'number', min: 0.01, max: 1, step: 0.01, default: 0.2 },
    { key: 'T', label: 'T — срок (лет)', kind: 'number', min: 0.01, max: 5, step: 0.01, default: 1 },
    { key: 'antithetic', label: 'Антитетические переменные', kind: 'boolean', default: false, hint: 'Снижение дисперсии: пары Z и −Z' },
    { key: 'iterations', label: 'Симуляций', kind: 'number', min: 1000, max: 1000000, default: 200000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 2024, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Учебник (ATM)', params: { type: 'call', S: 100, K: 100, r: 0.05, sigma: 0.2, T: 1 }, note: 'Black–Scholes: call ≈ 10.4506' },
    { name: 'Глубоко вне денег', params: { type: 'call', S: 100, K: 150, r: 0.05, sigma: 0.2, T: 0.5 }, note: 'Редкие выплаты — большая относительная ошибка МК' },
    { name: 'Защитный пут', params: { type: 'put', S: 100, K: 90, r: 0.03, sigma: 0.3, T: 1 } },
  ],
  exactAnswer: (p) => blackScholes(p.S, p.K, p.r, p.sigma, p.T, p.type as OptType).price,
  explanation: {
    what: 'Цена опциона — дисконтированное ожидание выплаты в **риск-нейтральном** мире, где актив растёт со ставкой $r$, а не с реальной доходностью. Монте-Карло моделирует $S_T$ и усредняет выплаты; формула Блэка–Шоулза даёт то же ожидание в закрытом виде.\n\nГреки — производные цены: дельта (хеджирующее число акций), гамма (как быстро меняется дельта), вега (чувствительность к волатильности). МК-оценки дельты и веги получены pathwise-методом: дифференцируем выплату вдоль траектории.',
    formulas: [
      { tex: 'C = e^{-rT}\\,\\mathbb E^{\\mathbb Q}\\big[(S_T-K)^+\\big] \\approx \\frac{e^{-rT}}{n}\\sum_i (S_T^{(i)}-K)^+' },
      { tex: 'C_{BS} = S\\,\\Phi(d_1) - K e^{-rT}\\Phi(d_2),\\quad d_{1,2} = \\frac{\\ln(S/K) + (r \\pm \\sigma^2/2)T}{\\sigma\\sqrt T}' },
      { tex: '\\Delta = \\Phi(d_1),\\quad \\Gamma = \\frac{\\varphi(d_1)}{S\\sigma\\sqrt T},\\quad \\nu = S\\varphi(d_1)\\sqrt T' },
    ],
    watch: 'Ошибка на лог-лог графике идёт параллельно линии $\\sigma/\\sqrt n$ — наклон −1/2. Включите антитетические переменные: коридор ДИ заметно сужается при той же скорости. Гамма максимальна у страйка и растёт при приближении экспирации; вега тоже максимальна около денег.',
    applications: 'Ценообразование деривативов на биржах и в банках, хеджирование портфелей опционов (дельта-гамма-хедж), торговля волатильностью. Для экзотических опционов (азиатских, барьерных, на корзину) закрытой формулы нет, и Монте-Карло — основной метод.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.strokeStyle = fg; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, h - 8); ctx.lineTo(w / 2, h - 8); ctx.lineTo(w, 8); ctx.stroke(); ctx.setLineDash([])
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath()
    for (let i = 0; i <= 100; i++) { const S = 40 + i * 1.2; const c = blackScholes(S, 100, 0.05, 0.25, 1, 'call').price; const X = (i / 100) * w, Y = h - 8 - (c / 60) * (h - 16); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
    ctx.stroke()
  },
})
