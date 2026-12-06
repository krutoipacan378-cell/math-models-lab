import { useRef, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart } from '../../components/charts'
import { Histogram, emptyMsg } from '../../components/CanvasCharts'
import { useCanvas } from '../../hooks/useCanvas'
import { usePalette } from '../../hooks/useTheme'
import { histogram } from '../../lib/stats'
import { fmt } from '../../lib/format'

type P = { method: string; iterations: number; seed: number; needle: number; spacing: number }

function View({ params }: ViewProps<P>) {
  const pal = usePalette()
  const pts = useRef<number[]>([])
  const [, force] = useState(0)
  const method = params.method as 'circle' | 'buffon'
  const needle = Math.min(params.needle, params.spacing)
  const sim = useSim('pi', { method, seed: params.seed, needle, spacing: params.spacing }, params.iterations, (s: any) => {
    if (s.pts.length) { pts.current.push(...s.pts) }
    force((x) => x + 1)
  })
  if (sim.status === 'idle' && pts.current.length) pts.current = []
  const s = sim.snap

  const canvas = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const size = Math.min(w, h) - 8
    const ox = (w - size) / 2, oy = (h - size) / 2
    const P = pts.current
    if (method === 'circle') {
      const sx = (x: number) => ox + ((x + 1) / 2) * size, sy = (y: number) => oy + ((1 - y) / 2) * size
      ctx.strokeStyle = pal.line; ctx.lineWidth = 1; ctx.strokeRect(ox + 0.5, oy + 0.5, size, size)
      for (let i = 0; i < P.length; i += 3) {
        ctx.fillStyle = P[i + 2] ? pal.s[0] : pal.s[1]
        ctx.fillRect(sx(P[i]) - 1, sy(P[i + 1]) - 1, 2, 2)
      }
      ctx.strokeStyle = pal.fg; ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.arc(ox + size / 2, oy + size / 2, size / 2, 0, Math.PI * 2); ctx.stroke()
    } else {
      const T = params.spacing * 6
      const sc = size / T
      const sx = (x: number) => ox + x * sc, sy = (y: number) => oy + size - y * sc
      ctx.strokeStyle = pal.fg2; ctx.lineWidth = 1
      for (let k = 0; k <= 6; k++) { const y = Math.round(sy(k * params.spacing)) + 0.5; ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + size, y); ctx.stroke() }
      ctx.lineWidth = 1
      const limit = Math.min(P.length, 5 * 3000)
      for (let i = 0; i < limit; i += 5) {
        ctx.strokeStyle = P[i + 4] ? pal.s[0] : pal.s[1]
        ctx.globalAlpha = 0.7
        ctx.beginPath(); ctx.moveTo(sx(P[i]), sy(P[i + 1])); ctx.lineTo(sx(P[i + 2]), sy(P[i + 3])); ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
    if (!P.length) emptyMsg(ctx, w, h, pal)
  }, [pal, sim.done, method, params.spacing, sim.status])

  const batch: number[] = s?.batch ?? []
  const bins = batch.length > 5 ? histogram(batch, 30) : []
  const err = s ? s.est - Math.PI : NaN
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ n: h.n, estimate: h.est, ci_low: h.lo, ci_high: h.hi, exact: Math.PI }))} />} /></Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={method === 'circle' ? 'Точки в квадрате [−1, 1]²' : 'Иглы на разлинованном полу'} actions={<span className="text-[11px] text-fg-3">показано до {method === 'circle' ? '20 000 точек' : '3 000 игл'}</span>}>
          <div className="mb-1 flex gap-3 text-[11px] text-fg-2">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: 'var(--s1)' }} />{method === 'circle' ? 'внутри круга' : 'пересекла линию'}</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: 'var(--s2)' }} />{method === 'circle' ? 'снаружи' : 'не пересекла'}</span>
          </div>
          <canvas ref={canvas.ref} className="aspect-square max-h-[460px] w-full" />
        </Panel>
        <div className="space-y-4">
          <StatsCard items={[
            { label: 'Оценка π', value: fmt(s?.est, 6), tone: 'accent' },
            { label: '95% ДИ', value: s ? `${fmt(s.lo, 4)} … ${fmt(s.hi, 4)}` : '—' },
            { label: 'Ошибка', value: fmt(err, 6), hint: s ? `точное π = ${Math.PI.toFixed(6)}` : undefined },
            { label: method === 'circle' ? 'Попаданий' : 'Пересечений', value: s ? `${s.hits.toLocaleString('ru-RU')}` : '—', hint: s ? `из ${s.n.toLocaleString('ru-RU')}` : undefined },
          ]} />
          <Panel title="Сходимость"><ConvergenceChart history={s?.history ?? []} exact={Math.PI} label="оценка π" /></Panel>
        </div>
      </div>
      <Panel title="Гистограмма оценок по пакетам из 1000 испытаний">
        <Histogram bins={bins} height={200} refLines={[{ v: Math.PI, label: 'π' }]} xLabel="оценка π по пакету" />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'pi',
  name: 'Оценка π',
  category: 'montecarlo',
  type: 'stochastic',
  View,
  order: 1,
  summary: 'Бросаем случайные точки в квадрат (или иглы на пол — задача Бюффона) и по доле попаданий оцениваем π.',
  paramsSchema: [
    { key: 'method', label: 'Метод', kind: 'select', default: 'circle', options: [{ value: 'circle', label: 'Точки в круге' }, { value: 'buffon', label: 'Игла Бюффона' }] },
    { key: 'iterations', label: 'Итераций', kind: 'number', min: 1000, max: 1000000, default: 100000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 42, integer: true, step: 1 },
    { key: 'needle', label: 'Длина иглы l', kind: 'number', min: 0.1, max: 1, step: 0.05, default: 0.8, hint: 'l ≤ t', showIf: (p) => p.method === 'buffon' },
    { key: 'spacing', label: 'Расстояние между линиями t', kind: 'number', min: 0.2, max: 2, step: 0.05, default: 1, showIf: (p) => p.method === 'buffon' },
  ],
  presets: [
    { name: 'Классика', params: { method: 'circle', iterations: 100000, seed: 42 } },
    { name: 'Миллион точек', params: { method: 'circle', iterations: 1000000, seed: 7 }, note: 'Ошибка падает как 1/√n — миллион даёт ~3 верных знака' },
    { name: 'Игла Бюффона', params: { method: 'buffon', iterations: 200000, needle: 1, spacing: 1, seed: 3 } },
  ],
  exactAnswer: () => Math.PI,
  explanation: {
    what: 'Площадь круга радиуса 1 равна $\\pi$, площадь описанного квадрата — 4. Если бросать точки равномерно в квадрат, доля попавших в круг стремится к $\\pi/4$. Это простейший пример метода Монте-Карло: детерминированную величину оцениваем через вероятность.\n\nИгла Бюффона (1777): игла длины $l$ падает на пол с параллельными линиями через $t$. Вероятность пересечь линию равна $2l/(\\pi t)$, откуда тоже можно выразить $\\pi$.',
    formulas: [
      { tex: '\\hat\\pi_n = 4\\cdot\\frac{1}{n}\\sum_{i=1}^n \\mathbf 1\\{x_i^2+y_i^2\\le 1\\}', caption: 'Оценка по точкам' },
      { tex: '\\mathrm{SE}(\\hat\\pi) = 4\\sqrt{\\frac{\\hat p(1-\\hat p)}{n}},\\quad \\text{ДИ}_{95\\%} = \\hat\\pi \\pm 1.96\\,\\mathrm{SE}', caption: 'Стандартная ошибка и доверительный интервал' },
      { tex: 'P(\\text{пересечение}) = \\frac{2l}{\\pi t}\;\\Rightarrow\; \\hat\\pi = \\frac{2 l\\, n}{t\\cdot \\#\\text{пересечений}}', caption: 'Игла Бюффона (l ≤ t)' },
    ],
    watch: 'На графике сходимости ось $n$ логарифмическая: коридор ДИ сужается в $\\sqrt{10}\\approx 3.16$ раза при каждом десятикратном росте числа итераций — это закон $1/\\sqrt n$. Оценка «гуляет» вокруг оранжевой линии точного ответа и всё реже выходит из коридора. Гистограмма оценок по пакетам похожа на колокол — это ЦПТ в действии.',
    applications: 'Метод Монте-Карло — рабочая лошадка для многомерных интегралов: оценка рисков и цен деривативов, перенос излучения в физике, рендеринг (path tracing) в компьютерной графике, байесовская статистика (MCMC).',
  },
  preview(ctx, w, h, color, fg) {
    let a = 7
    const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    const size = h - 8, ox = (w - size) / 2, oy = 4
    for (let i = 0; i < 700; i++) {
      const x = r() * 2 - 1, y = r() * 2 - 1
      ctx.fillStyle = x * x + y * y <= 1 ? color : fg
      ctx.globalAlpha = x * x + y * y <= 1 ? 0.9 : 0.5
      ctx.fillRect(ox + ((x + 1) / 2) * size, oy + ((y + 1) / 2) * size, 1.6, 1.6)
    }
    ctx.globalAlpha = 1
    ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(w / 2, h / 2, size / 2, 0, 7); ctx.stroke()
  },
})
