import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { growthRate } from './kelly.compute'
import { fmt, pct } from '../../lib/format'
import { linspace } from '../../lib/stats'

type P = { p: number; b: number; T: number; iterations: number; seed: number }
const LABELS = ['½ Келли', 'Келли', '2× Келли']
const COLORS = ['var(--s3)', 'var(--s1)', 'var(--s2)']

function View({ params: p }: ViewProps<P>) {
  const fStar = p.p - (1 - p.p) / p.b
  const fs = fStar > 0 ? [fStar / 2, fStar, Math.min(0.999, 2 * fStar)] : [0, 0, 0]
  const sim = useSim('kelly', { p: p.p, b: p.b, T: p.T, fractions: fs, seed: p.seed }, p.iterations)
  const s = sim.snap
  const fMax = Math.min(0.999, Math.max(0.05, fStar * 3))
  const gCurve = linspace(0, fMax, 200).map((f) => ({ f, g: growthRate(f, p.p, p.b) }))
  const series = [0, 1, 2].map((j) => ({ key: 'm' + j, name: LABELS[j], color: COLORS[j] }))
  return (
    <>
      {fStar <= 0 && <Note tone="warn">При этих параметрах ожидаемый выигрыш отрицателен (f* = {fmt(fStar, 3)} ≤ 0): Келли советует не ставить вовсе.</Note>}
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.stats ?? []).map((x: any, j: number) => ({ strategy: LABELS[j], fraction: x.f, growth_per_bet: x.growth, median_final: x.medianFinal, avg_max_drawdown: x.avgDD, p_drawdown_50: x.pDD50, p_below_start: x.pBelow }))} />} /></Panel>
      <StatsCard items={[
        { label: 'f* (доля Келли)', value: pct(Math.max(0, fStar), 1), hint: 'p − q/b', tone: 'accent' },
        { label: 'Рост за ставку (Келли)', value: fmt(growthRate(Math.max(0, fStar), p.p, p.b), 5), hint: 'максимум E[ln W]' },
        { label: 'Матожидание ставки', value: fmt(p.p * p.b - (1 - p.p), 3), hint: 'на 1 у.е.' },
        { label: '2× Келли: рост', value: fmt(growthRate(fs[2], p.p, p.b), 5), hint: '≈ 0 — нет роста!' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Средний log₁₀ капитала (геометрический рост)">
          <LineChartBox data={s?.meanLog ?? []} x="t" height={260} xLabel="ставка №" series={series} refY={[{ v: 0 }]} />
        </Panel>
        <Panel title="Одна и та же серия бросков — три стратегии (log₁₀ W)">
          <LineChartBox data={s?.sample ?? []} x="t" height={260} xLabel="ставка №" series={[0, 1, 2].map((j) => ({ key: 's' + j, name: LABELS[j], color: COLORS[j], width: 1.4 }))} refY={[{ v: 0 }]} />
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title="Рост и просадки по стратегиям">
          <div className="overflow-x-auto">
            <table className="num w-full text-[13px]">
              <thead><tr className="text-left text-[13px] tracking-wider text-fg-3"><th className="py-1 pr-3 font-normal">Стратегия</th><th className="pr-3 font-normal">f</th><th className="pr-3 font-normal">Медиана W_T</th><th className="pr-3 font-normal">10%…90%</th><th className="pr-3 font-normal">Ср. макс. просадка</th><th className="pr-3 font-normal">P(просадка ≥ 50%)</th><th className="font-normal">P(W_T &lt; W₀)</th></tr></thead>
              <tbody>
                {(s?.stats ?? fs.map((f) => ({ f }))).map((x: any, j: number) => (
                  <tr key={j} className="border-t border-line">
                    <td className="py-1.5 pr-3 font-sans"><span style={{ color: COLORS[j] }}>■</span> {LABELS[j]}</td>
                    <td className="pr-3">{pct(x.f, 1)}</td>
                    <td className="pr-3">{x.medianFinal !== undefined ? '×' + fmt(x.medianFinal, 3) : '—'}</td>
                    <td className="pr-3 text-fg-2">{x.q10 !== undefined ? `×${fmt(x.q10, 2)} … ×${fmt(x.q90, 2)}` : '—'}</td>
                    <td className="pr-3">{x.avgDD !== undefined ? pct(x.avgDD, 1) : '—'}</td>
                    <td className="pr-3">{x.pDD50 !== undefined ? pct(x.pDD50, 1) : '—'}</td>
                    <td>{x.pBelow !== undefined ? pct(x.pBelow, 1) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Скорость роста g(f) = E[ln(1 + f·X)]">
          <LineChartBox data={gCurve} x="f" height={220} xLabel="доля капитала f" series={[{ key: 'g', name: 'g(f)' }]} refY={[{ v: 0 }]}
            refX={fs.map((f, j) => ({ v: f, label: LABELS[j], color: COLORS[j] }))} xFmt={(v) => pct(v, 0)} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'kelly',
  name: 'Критерий Келли',
  category: 'finance',
  type: 'stochastic',
  View,
  order: 4,
  summary: 'Какую долю капитала ставить на выгодное пари? Full / half / 2× Kelly: рост банкролла против глубины просадок.',
  paramsSchema: [
    { key: 'p', label: 'p — вероятность выигрыша', kind: 'number', min: 0.01, max: 0.99, step: 0.01, default: 0.55 },
    { key: 'b', label: 'b — коэффициент (чистый выигрыш на 1)', kind: 'number', min: 0.1, max: 10, step: 0.1, default: 1 },
    { key: 'T', label: 'Ставок в серии', kind: 'number', min: 10, max: 5000, step: 10, integer: true, default: 1000 },
    { key: 'iterations', label: 'Серий (симуляций)', kind: 'number', min: 1000, max: 1000000, default: 5000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 31, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Монета 55/45', params: { p: 0.55, b: 1, T: 1000 }, note: 'f* = 10%' },
    { name: 'Длинный шанс', params: { p: 0.2, b: 5, T: 2000 }, note: 'Редкие крупные выигрыши: f* = 4%' },
    { name: 'Невыгодная ставка', params: { p: 0.48, b: 1, T: 500 } },
  ],
  explanation: {
    what: 'Если ставить слишком мало, капитал растёт медленно; слишком много — неизбежные проигрышные серии съедают банкролл. Келли выбирает долю $f$, максимизирующую **ожидаемый логарифм** капитала — то есть долгосрочную геометрическую скорость роста.\n\nКлючевой факт: при $f = 2f^*$ скорость роста падает почти до нуля, а при большем $f$ становится отрицательной — даже при выгодной ставке капитал стремится к нулю. Половина Келли даёт ~75% роста при вдвое меньшей волатильности.',
    formulas: [
      { tex: 'f^* = p - \\frac{q}{b} = \\frac{bp - q}{b}' },
      { tex: 'g(f) = p\\ln(1 + fb) + q\\ln(1 - f)', caption: 'Средний рост log-капитала за ставку' },
      { tex: 'g(f^*/2) \\approx \\tfrac34\\, g(f^*),\\qquad g(2f^*) \\approx 0' },
    ],
    watch: 'На левом графике средний log-капитал растёт быстрее всего у Келли, а у 2× Келли почти не растёт. На правом — одна серия бросков: 2× Келли летает вверх-вниз, ½ Келли — плавнее. В таблице сравните просадки: удвоение доли делает падение на 50% почти гарантированным.',
    applications: 'Управление размером позиций в трейдинге и хедж-фондах (Эд Торп, Renaissance), ставки в блэкджеке и спорте, распределение капитала между стратегиями, теория информации (Келли работал в Bell Labs с Шенноном).',
  },
  preview(ctx, w, h, color, fg) {
    const g = (f: number) => 0.55 * Math.log(1 + f) + 0.45 * Math.log(1 - f)
    ctx.strokeStyle = fg; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, h * 0.6); ctx.lineTo(w, h * 0.6); ctx.stroke(); ctx.setLineDash([])
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath()
    for (let i = 0; i <= 100; i++) { const f = (i / 100) * 0.3; const X = (i / 100) * w, Y = h * 0.6 - g(f) * 1500; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
    ctx.stroke(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(w / 3, h * 0.6 - g(0.1) * 1500, 4, 0, 7); ctx.fill()
  },
})
