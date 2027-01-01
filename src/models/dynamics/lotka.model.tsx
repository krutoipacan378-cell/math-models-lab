import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { rk4 } from '../../lib/ode'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { PhasePortrait } from '../../components/CanvasCharts'
import { fmt } from '../../lib/format'

type P = { alpha: number; beta: number; delta: number; gamma: number; K: number; x0: number; y0: number; T: number }

export function simulateLV(p: P) {
  const logistic = p.K > 0
  const f = (_t: number, [x, y]: number[]) => [
    p.alpha * x * (logistic ? 1 - x / p.K : 1) - p.beta * x * y,
    p.delta * x * y - p.gamma * y,
  ]
  const h = 0.01
  const res = rk4(f, [p.x0, p.y0], 0, p.T, h, (y) => y.map((v) => Math.max(0, v)))
  const stride = Math.max(1, Math.floor(res.t.length / 1500))
  const rows: { t: number; x: number; y: number }[] = []
  for (let i = 0; i < res.t.length; i += stride) rows.push({ t: res.t[i], x: res.y[i][0], y: res.y[i][1] })
  return rows
}

function View({ params: p, setParams }: ViewProps<P>) {
  const rows = useMemo(() => simulateLV(p), [p])
  const pb = usePlayback(rows.length, { autoplay: true })
  const cur = rows[Math.min(pb.idx, rows.length - 1)]
  const logistic = p.K > 0
  const eq = logistic
    ? { x: p.gamma / p.delta, y: (p.alpha / p.beta) * (1 - p.gamma / (p.delta * p.K)) }
    : { x: p.gamma / p.delta, y: p.alpha / p.beta }
  const V = (x: number, y: number) => p.delta * x - p.gamma * Math.log(x) + p.beta * y - p.alpha * Math.log(y)
  const V0 = V(rows[0].x, rows[0].y), V1 = V(rows[rows.length - 1].x, rows[rows.length - 1].y)
  const xs = rows.map((r) => r.x), ys = rows.map((r) => r.y)
  const xmax = Math.max(...xs, eq.x) * 1.15, ymax = Math.max(...ys, eq.y) * 1.15
  const f = useMemo(() => (x: number, y: number): [number, number] => [p.alpha * x * (logistic ? 1 - x / p.K : 1) - p.beta * x * y, p.delta * x * y - p.gamma * y], [p, logistic])
  const traj = useMemo(() => [{ pts: rows.map((r) => [r.x, r.y] as [number, number]), color: 'var(--s1)' }], [rows])
  const trajResolved = traj.map((t) => ({ ...t, color: undefined }))
  const period = useMemo(() => {
    // период по пересечениям x через среднее снизу вверх
    const m = eq.x, ts: number[] = []
    for (let i = 1; i < rows.length; i++) if (rows[i - 1].x < m && rows[i].x >= m) ts.push(rows[i].t)
    return ts.length > 1 ? (ts[ts.length - 1] - ts[0]) / (ts.length - 1) : NaN
  }, [rows, eq.x])

  return (
    <>
      <Panel><PlaybackBar pb={pb} n={rows.length} label={`t = ${cur.t.toFixed(2)}`} /></Panel>
      <StatsCard items={[
        { label: 'Жертвы x(t)', value: fmt(cur.x, 3), tone: 'accent' },
        { label: 'Хищники y(t)', value: fmt(cur.y, 3) },
        { label: 'Равновесие (x*, y*)', value: `${fmt(eq.x, 3)}, ${fmt(eq.y, 3)}` },
        { label: 'Период колебаний', value: Number.isFinite(period) ? fmt(period, 3) : '—', hint: logistic ? undefined : `малые колебания: 2π/√(αγ) = ${fmt((2 * Math.PI) / Math.sqrt(p.alpha * p.gamma), 3)}` },
        { label: 'Дрейф инварианта V', value: logistic ? 'н/п' : fmt(Math.abs(V1 - V0), 2), hint: logistic ? 'с ёмкостью K V убывает' : 'точность RK4' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Численность во времени" actions={<CsvButton rows={() => rows} />}>
          <LineChartBox data={rows} x="t" height={300} xLabel="время t" series={[{ key: 'x', name: 'жертвы x' }, { key: 'y', name: 'хищники y' }]} refX={[{ v: cur.t, color: 'var(--fg-3)' }]} />
        </Panel>
        <Panel title="Фазовый портрет" actions={<span className="text-[13px] text-fg-3">клик — новый старт</span>}>
          <PhasePortrait f={f} view={{ x0: 0, x1: xmax, y0: 0, y1: ymax }} trajectories={trajResolved} headIndex={pb.idx} height={300}
            xLabel="жертвы x" yLabel="хищники y" points={[{ x: eq.x, y: eq.y, label: 'равновесие' }]}
            onPick={(x, y) => x > 0 && y > 0 && setParams({ x0: +x.toFixed(2), y0: +y.toFixed(2) })} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'lotka-volterra',
  name: 'Хищник–жертва (Лотка–Вольтерра)',
  category: 'dynamics',
  type: 'dynamic',
  View,
  order: 3,
  summary: 'Две популяции — зайцы и рыси: жертвы размножаются, хищники ими питаются. Получаются вечные циклы или затухающая спираль.',
  paramsSchema: [
    { key: 'alpha', label: 'α — рождаемость жертв', kind: 'number', min: 0.1, max: 3, step: 0.05, default: 1.1 },
    { key: 'beta', label: 'β — интенсивность охоты', kind: 'number', min: 0.05, max: 2, step: 0.01, default: 0.4 },
    { key: 'delta', label: 'δ — рост хищников от еды', kind: 'number', min: 0.05, max: 2, step: 0.01, default: 0.1 },
    { key: 'gamma', label: 'γ — смертность хищников', kind: 'number', min: 0.1, max: 3, step: 0.05, default: 0.4 },
    { key: 'K', label: 'K — ёмкость среды (0 = ∞)', kind: 'number', min: 0, max: 100, step: 1, default: 0, hint: 'Логистическое ограничение для жертв' },
    { key: 'x0', label: 'x₀ жертвы', kind: 'number', min: 0.1, max: 50, step: 0.1, default: 10 },
    { key: 'y0', label: 'y₀ хищники', kind: 'number', min: 0.1, max: 30, step: 0.1, default: 10 },
    { key: 'T', label: 'Горизонт T', kind: 'number', min: 10, max: 200, step: 5, default: 60 },
  ],
  presets: [
    { name: 'Цикл', params: { alpha: 1.1, beta: 0.4, delta: 0.1, gamma: 0.4, K: 0, x0: 10, y0: 10, T: 60 }, note: 'Классические незатухающие колебания' },
    { name: 'Устойчивость', params: { alpha: 1.1, beta: 0.4, delta: 0.1, gamma: 0.4, K: 30, x0: 10, y0: 10, T: 120 }, note: 'Ёмкость среды превращает цикл в спираль к равновесию' },
    { name: 'Всплески', params: { alpha: 2, beta: 0.6, delta: 0.08, gamma: 1.2, K: 0, x0: 2, y0: 1, T: 60 }, note: 'Далеко от равновесия: редкие резкие пики' },
  ],
  explanation: {
    what: 'Жертвы $x$ размножаются экспоненциально, пока их не съедают; хищники $y$ растут, только если есть еда, и вымирают без неё. Встречи пропорциональны произведению $xy$ (закон действующих масс).\n\nБез ограничения среды система консервативна: траектории — замкнутые орбиты, у каждой своя амплитуда. Добавление ёмкости $K$ делает равновесие устойчивым фокусом.',
    formulas: [
      { tex: '\\dot x = \\alpha x\\,(1 - x/K) - \\beta x y,\\qquad \\dot y = \\delta x y - \\gamma y' },
      { tex: '(x^*, y^*) = \\left(\\frac{\\gamma}{\\delta},\\; \\frac{\\alpha}{\\beta}\\right)\\quad (K=\\infty)', caption: 'Нетривиальное равновесие' },
      { tex: 'V(x,y) = \\delta x - \\gamma\\ln x + \\beta y - \\alpha \\ln y = \\text{const}', caption: 'Первый интеграл (сохраняется без K)' },
      { tex: 'y_{n+1} = y_n + \\tfrac{h}{6}(k_1 + 2k_2 + 2k_3 + k_4)', caption: 'Шаг Рунге–Кутты 4-го порядка, h = 0.01' },
    ],
    watch: 'Пик хищников всегда отстаёт от пика жертв примерно на четверть периода. На фазовом портрете поле стрелок показывает направление движения; кликните, чтобы запустить траекторию из другой точки — орбиты вложены друг в друга вокруг равновесия. Метрика «дрейф V» показывает, насколько хорошо численный метод сохраняет инвариант.',
    applications: 'Динамика популяций (знаменитые данные о зайцах и рысях компании Гудзонова залива), эпидемиология, модели конкуренции фирм, циклы в экономике (модель Гудвина: занятость vs доля зарплат), химическая кинетика.',
  },
  preview(ctx, w, h, color, fg) {
    const rows = simulateLV({ alpha: 1.1, beta: 0.4, delta: 0.1, gamma: 0.4, K: 0, x0: 10, y0: 10, T: 40 })
    const mx = Math.max(...rows.map((r) => Math.max(r.x, r.y)))
    for (const [k, c] of [['x', color], ['y', fg]] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = 1.8; ctx.beginPath()
      rows.forEach((r, i) => { const X = (r.t / 40) * w, Y = h - 6 - ((r as any)[k] / mx) * (h - 12); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) })
      ctx.stroke()
    }
  },
})
