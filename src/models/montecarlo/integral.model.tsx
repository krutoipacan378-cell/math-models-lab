import { useRef, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim, useTask } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart } from '../../components/charts'
import { CanvasPlot, Histogram } from '../../components/CanvasCharts'
import { histogram } from '../../lib/stats'
import { fmt } from '../../lib/format'
import { tryCompile } from '../../lib/userFn'

type P = { expr: string; a: number; b: number; method: string; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  const check = tryCompile(p.expr)
  const valid = !check.error && p.b > p.a
  const ref = useTask<{ value: number; curve: { x: number; y: number }[]; fmin: number; fmax: number }>('integral.reference', { expr: p.expr, a: p.a, b: p.b }, { enabled: valid, debounce: 200 })
  const r = ref.result
  const pts = useRef<number[]>([])
  const [, force] = useState(0)
  const sim = useSim('integral', { expr: p.expr, a: p.a, b: p.b, method: p.method, seed: p.seed, fmin: r?.fmin ?? 0, fmax: r?.fmax ?? 1 }, p.iterations, (s: any) => { pts.current.push(...s.pts); force((x) => x + 1) })
  if (sim.status === 'idle' && pts.current.length) pts.current = []
  const s = sim.snap
  const exact = r && Number.isFinite(r.value) ? r.value : null
  const pad = r ? (r.fmax - r.fmin) * 0.08 || 1 : 1
  const view = { x0: p.a, x1: p.b, y0: (r?.fmin ?? 0) - pad, y1: (r?.fmax ?? 1) + pad }
  const bins = s && s.batch.length > 5 ? histogram(s.batch, 30) : []

  return (
    <>
      {!valid && <Note tone="error">{check.error ? `Ошибка в f(x): ${check.error}` : 'Нужно a < b'}</Note>}
      <Panel><RunControls sim={sim} disabled={!valid || !r || ref.busy} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ n: h.n, estimate: h.est, ci_low: h.lo, ci_high: h.hi, reference: exact ?? '' }))} />} /></Panel>
      <StatsCard items={[
        { label: 'Оценка МК', value: fmt(s?.est, 6), tone: 'accent' },
        { label: '95% ДИ', value: s ? `± ${fmt(s.half, 4)}` : '—' },
        { label: 'Численно (Симпсон)', value: fmt(exact ?? NaN, 8) },
        { label: 'Абс. ошибка', value: s && exact != null ? fmt(Math.abs(s.est - exact), 6) : '—', hint: s && exact != null ? `в ДИ: ${Math.abs(s.est - exact) <= s.half ? 'да' : 'нет'}` : undefined },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={p.method === 'mean' ? 'f(x) и случайные точки xᵢ' : 'Метод «попал / не попал»'}>
          <CanvasPlot view={view} height={320} xLabel="x" yLabel="f(x)" deps={[r, sim.done, p.method]}
            onPointer={(x) => { const c = r?.curve; if (!c) return null; const i = Math.round(((x - p.a) / (p.b - p.a)) * (c.length - 1)); return c[i] ? [`x = ${fmt(x, 3)}`, `f(x) = ${fmt(c[i].y, 4)}`] : null }}
            draw={(ctx, sc, pal) => {
              if (!r) return
              ctx.fillStyle = pal.s[0]; ctx.globalAlpha = 0.16
              ctx.beginPath(); ctx.moveTo(sc.sx(p.a), sc.sy(0)); r.curve.forEach((q) => ctx.lineTo(sc.sx(q.x), sc.sy(q.y))); ctx.lineTo(sc.sx(p.b), sc.sy(0)); ctx.fill()
              ctx.globalAlpha = 1
              ctx.strokeStyle = pal.fg3; ctx.beginPath(); ctx.moveTo(sc.sx(p.a), sc.sy(0)); ctx.lineTo(sc.sx(p.b), sc.sy(0)); ctx.stroke()
              const P = pts.current
              for (let i = 0; i < P.length; i += 3) {
                ctx.fillStyle = P[i + 2] ? pal.s[0] : pal.s[1]
                ctx.fillRect(sc.sx(P[i]) - 1.2, sc.sy(P[i + 1]) - 1.2, 2.4, 2.4)
              }
              ctx.strokeStyle = pal.fg; ctx.lineWidth = 2; ctx.beginPath()
              r.curve.forEach((q, i) => (i ? ctx.lineTo(sc.sx(q.x), sc.sy(q.y)) : ctx.moveTo(sc.sx(q.x), sc.sy(q.y))))
              ctx.stroke()
            }} />
        </Panel>
        <Panel title="Сходимость"><ConvergenceChart history={s?.history ?? []} exact={exact} label="оценка ∫" height={286} /></Panel>
      </div>
      <Panel title="Распределение оценок по пакетам из 500 точек">
        <Histogram bins={bins} height={200} refLines={exact != null ? [{ v: exact, label: 'численно' }] : []} />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'mc-integral',
  name: 'Интеграл методом Монте-Карло',
  category: 'montecarlo',
  type: 'stochastic',
  View,
  order: 2,
  summary: 'Введите любую f(x) и отрезок [a, b] — сравним оценку Монте-Карло с точным численным интегрированием.',
  paramsSchema: [
    { key: 'expr', label: 'f(x)', kind: 'text', default: 'sin(x)^2 * exp(-x/3)', placeholder: 'например x^2 + sin(3x)', hint: 'Синтаксис mathjs: sin, cos, exp, log, sqrt, abs, ^, pi, e' },
    { key: 'a', label: 'a', kind: 'number', min: -10, max: 10, step: 0.1, default: 0 },
    { key: 'b', label: 'b', kind: 'number', min: -10, max: 20, step: 0.1, default: 6 },
    { key: 'method', label: 'Метод', kind: 'select', default: 'mean', options: [{ value: 'mean', label: 'Среднее значение f' }, { value: 'hitmiss', label: 'Попал / не попал' }] },
    { key: 'iterations', label: 'Итераций', kind: 'number', min: 1000, max: 1000000, default: 100000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 1, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Затухающая волна', params: { expr: 'sin(x)^2 * exp(-x/3)', a: 0, b: 6, method: 'mean' } },
    { name: 'Гаусс', params: { expr: 'exp(-x^2)', a: -3, b: 3, method: 'hitmiss' }, note: 'Ответ ≈ √π ≈ 1.7724' },
    { name: 'Осцилляции', params: { expr: 'sin(10x) * x', a: 0, b: 3, method: 'mean' }, note: 'Знакопеременная функция — дисперсия выше' },
  ],
  explanation: {
    what: 'Интеграл — это длина отрезка, умноженная на среднее значение функции. Берём $x_i$ равномерно на $[a,b]$, усредняем $f(x_i)$ — по закону больших чисел получаем интеграл. Метод «попал / не попал» бросает точки в прямоугольник и считает долю под кривой (с учётом знака).\n\nЭталон считается адаптивным методом Симпсона с точностью $10^{-10}$.',
    formulas: [
      { tex: '\\int_a^b f(x)\\,dx \\approx \\frac{b-a}{n}\\sum_{i=1}^n f(x_i),\\quad x_i\\sim U[a,b]' },
      { tex: '\\mathrm{SE} = \\frac{(b-a)\\,\\sigma_f}{\\sqrt n}', caption: 'Ошибка не зависит от размерности!' },
      { tex: 'S \\approx (b-a)\\,H\\cdot\\frac{\\#\\{y_i \\text{ под кривой}\\}}{n}', caption: 'Попал / не попал, H — высота прямоугольника' },
    ],
    watch: 'Сравните два метода на одной функции: у «попал / не попал» дисперсия обычно больше, и коридор ДИ шире. Ошибка падает как $1/\\sqrt n$ — для одной точности на знак больше нужно в 100 раз больше точек. В одномерном случае Симпсон намного точнее; преимущество Монте-Карло проявляется в высоких размерностях.',
    applications: 'Многомерные интегралы в физике частиц и статистической механике, ценообразование экзотических опционов, байесовские апостериорные средние, глобальное освещение в 3D-графике.',
  },
  preview(ctx, w, h, color, fg) {
    const f = (x: number) => Math.sin(x) ** 2 * Math.exp(-x / 3)
    let a = 3; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 400; i++) { const x = r() * 6, y = r() * 0.8; ctx.fillStyle = y < f(x) ? color : fg; ctx.globalAlpha = 0.7; ctx.fillRect((x / 6) * w, h - 4 - (y / 0.8) * (h - 8), 1.6, 1.6) }
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath()
    for (let i = 0; i <= 100; i++) { const x = (i / 100) * 6; const X = (x / 6) * w, Y = h - 4 - (f(x) / 0.8) * (h - 8); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
    ctx.stroke()
  },
})
