import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { rk4 } from '../../lib/ode'
import { fmt } from '../../lib/format'

type P = { r: number; K: number; N0: number; T: number; harvest: number }

export function growth(p: P) {
  const f = (_t: number, [N]: number[]) => [p.r * N * (1 - N / p.K) - p.harvest]
  const sol = rk4(f, [p.N0], 0, p.T, p.T / 600, (y) => [Math.max(0, y[0])])
  return sol.t.map((t, i) => {
    const exact = p.K / (1 + ((p.K - p.N0) / p.N0) * Math.exp(-p.r * t))
    return { t, logistic: sol.y[i][0], exponential: p.N0 * Math.exp(p.r * t), exact: p.harvest === 0 ? exact : undefined }
  })
}

function View({ params: p }: ViewProps<P>) {
  const rows = useMemo(() => growth(p), [p])
  const pb = usePlayback(rows.length, { autoplay: true })
  const cur = rows[Math.min(pb.idx, rows.length - 1)]
  const tInfl = p.N0 < p.K / 2 ? Math.log((p.K - p.N0) / p.N0) / p.r : NaN
  const maxErr = p.harvest === 0 ? Math.max(...rows.map((r) => Math.abs(r.logistic - (r.exact ?? 0)))) : NaN
  const msy = (p.r * p.K) / 4
  const shown = rows.slice(0, pb.idx + 1)
  const phase = Array.from({ length: 101 }, (_, i) => { const N = (i / 100) * p.K * 1.2; return { N, logistic: p.r * N * (1 - N / p.K) - p.harvest, exponential: p.r * N } })
  // равновесия с отловом: r N (1 − N/K) = H
  const disc = 1 - (4 * p.harvest) / (p.r * p.K)
  const eqs = disc >= 0 ? [(p.K / 2) * (1 - Math.sqrt(disc)), (p.K / 2) * (1 + Math.sqrt(disc))] : []
  return (
    <>
      <Panel><PlaybackBar pb={pb} n={rows.length} label={`t = ${cur.t.toFixed(2)}`} /></Panel>
      <StatsCard items={[
        { label: 'Логистический N(t)', value: fmt(cur.logistic, 4), tone: 'accent' },
        { label: 'Экспоненциальный N(t)', value: fmt(cur.exponential, 4) },
        { label: 'Время удвоения (эксп.)', value: fmt(Math.log(2) / p.r, 4), hint: 'ln 2 / r' },
        { label: 'Точка перегиба', value: Number.isFinite(tInfl) ? `t = ${fmt(tInfl, 3)}` : '—', hint: 'N = K/2, макс. скорость роста' },
        { label: 'Макс. устойчивый улов', value: fmt(msy, 4), hint: p.harvest > msy ? 'отлов выше MSY → вымирание' : 'rK/4' },
        { label: 'Ошибка RK4 vs формула', value: p.harvest === 0 ? fmt(maxErr, 2) : 'н/п' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Численность во времени" actions={<CsvButton rows={() => rows} />}>
          <LineChartBox data={shown} x="t" height={320} xLabel="время t" xDomain={[0, p.T]} yDomain={[0, Math.max(p.K * 1.3, p.N0 * 1.1)]}
            series={[{ key: 'logistic', name: 'логистический' }, { key: 'exponential', name: 'экспоненциальный' }]}
            refY={[{ v: p.K, label: 'K — ёмкость' }, { v: p.K / 2, label: 'K/2', color: 'var(--fg-3)' }]} />
        </Panel>
        <Panel title="Скорость роста dN/dt от N">
          <LineChartBox data={phase} x="N" height={320} xLabel="N" series={[{ key: 'logistic', name: 'логистический' }, { key: 'exponential', name: 'экспоненциальный' }]}
            refY={[{ v: 0 }]} refX={[{ v: cur.logistic, color: 'var(--accent)', label: 'сейчас' }, ...eqs.map((e, i) => ({ v: e, label: i ? 'устойчиво' : 'неустойчиво' }))]} yDomain={[Math.min(-p.harvest * 1.2, -0.01), msy * 1.6]} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'population-growth',
  name: 'Рост популяции: логистический vs экспоненциальный',
  category: 'dynamics',
  type: 'dynamic',
  View,
  order: 5,
  summary: 'Мальтус против Ферхюльста: неограниченный рост против насыщения у ёмкости среды. Плюс отлов и максимальный устойчивый улов.',
  paramsSchema: [
    { key: 'r', label: 'r — скорость роста', kind: 'number', min: 0.01, max: 3, step: 0.01, default: 0.5 },
    { key: 'K', label: 'K — ёмкость среды', kind: 'number', min: 10, max: 10000, step: 10, default: 1000 },
    { key: 'N0', label: 'N₀ — начальная численность', kind: 'number', min: 1, max: 5000, step: 1, default: 10 },
    { key: 'harvest', label: 'H — отлов в единицу времени', kind: 'number', min: 0, max: 500, step: 1, default: 0 },
    { key: 'T', label: 'Горизонт T', kind: 'number', min: 5, max: 100, step: 1, default: 20 },
  ],
  presets: [
    { name: 'S-кривая', params: { r: 0.5, K: 1000, N0: 10, harvest: 0, T: 20 } },
    { name: 'Перенаселение', params: { r: 0.8, K: 1000, N0: 2500, harvest: 0, T: 10 }, note: 'Старт выше ёмкости — популяция сокращается до K' },
    { name: 'Устойчивый отлов', params: { r: 0.5, K: 1000, N0: 600, harvest: 100, T: 30 }, note: 'H < rK/4: популяция стабилизируется' },
    { name: 'Перелов', params: { r: 0.5, K: 1000, N0: 600, harvest: 130, T: 30 }, note: 'H > rK/4 = 125: вымирание' },
  ],
  explanation: {
    what: 'Экспоненциальный рост (Мальтус) предполагает, что каждый особь размножается с постоянной скоростью — численность удваивается через фиксированное время. В реальности ресурсы ограничены: логистическая модель (Ферхюльст) замедляет рост по мере приближения к ёмкости среды $K$.\n\nПри постоянном отлове $H$ появляются два равновесия; если $H$ превышает максимальную скорость роста $rK/4$, популяция гибнет — это модель коллапса рыболовства.',
    formulas: [
      { tex: '\\dot N = rN \\;\\Rightarrow\\; N(t) = N_0 e^{rt},\\qquad t_2 = \\frac{\\ln 2}{r}' },
      { tex: '\\dot N = rN\\left(1 - \\frac NK\\right) - H' },
      { tex: 'N(t) = \\frac{K}{1 + \\frac{K-N_0}{N_0}e^{-rt}}\\quad (H = 0)', caption: 'Точное решение — проверка RK4' },
      { tex: 'H_{\\max} = \\frac{rK}{4}\\;\\text{ при } N = \\frac K2', caption: 'Максимальный устойчивый улов (MSY)' },
    ],
    watch: 'В начале кривые неотличимы — пока $N \\ll K$, логистический рост почти экспоненциальный. Перегиб S-кривой — в точке $K/2$, где скорость роста максимальна (вершина параболы справа). С отловом: два пересечения параболы с нулём — левое равновесие неустойчиво, правое устойчиво; при «Перелове» парабола целиком ниже нуля.',
    applications: 'Экология и управление рыболовством, рост бактерий в чашке Петри, диффузия инноваций и рост пользователей продукта (S-кривая), демография, рост опухолей, рынки с насыщением.',
  },
  preview(ctx, w, h, color, fg) {
    const rows = growth({ r: 0.5, K: 1, N0: 0.01, T: 20, harvest: 0 })
    for (const [k, c] of [['logistic', color], ['exponential', fg]] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.beginPath()
      rows.forEach((r, i) => { const v = Math.min(1.3, (r as any)[k]); const X = (r.t / 20) * w, Y = h - 4 - (v / 1.3) * (h - 8); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }); ctx.stroke()
    }
  },
})
