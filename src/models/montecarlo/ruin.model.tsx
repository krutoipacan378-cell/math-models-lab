import { useRef } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart } from '../../components/charts'
import { CanvasPlot, Histogram } from '../../components/CanvasCharts'
import { ruinExact } from './ruin.compute'
import { fmt, pct } from '../../lib/format'

type P = { start: number; target: number; p: number; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  const start = Math.min(p.start, p.target - 1)
  const paths = useRef<number[][]>([])
  const sim = useSim('ruin', { start, target: p.target, p: p.p, seed: p.seed, maxSteps: 1_000_000 }, p.iterations, (s: any) => { paths.current.push(...s.newPaths) })
  if (sim.status === 'idle' && paths.current.length) paths.current = []
  const s = sim.snap
  const ex = ruinExact(start, p.target, p.p)
  const est = s ? s.ruined / s.n : NaN
  const half = s ? 1.96 * Math.sqrt((est * (1 - est)) / s.n) : NaN
  const maxLen = Math.max(50, ...paths.current.map((q) => q.length))
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ n: h.n, p_ruin: h.est, ci_low: h.lo, ci_high: h.hi, exact: ex.ruin }))} />} /></Panel>
      <StatsCard items={[
        { label: 'P(разорение) — МК', value: s ? pct(est) : '—', hint: s ? `± ${pct(half)}` : undefined, tone: 'accent' },
        { label: 'P(разорение) — точно', value: pct(ex.ruin), hint: fmt(ex.ruin, 5) },
        { label: 'Ср. длительность — МК', value: s ? fmt(s.meanDur, 4) : '—' },
        { label: 'Ср. длительность — точно', value: fmt(ex.duration, 5) },
        { label: 'Ожид. выигрыш за ход', value: fmt(2 * p.p - 1, 3), hint: p.p < 0.5 ? 'казино в плюсе' : p.p > 0.5 ? 'игрок в плюсе' : 'честная игра' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Траектории капитала (первые 40 игр)">
          <CanvasPlot view={{ x0: 0, x1: maxLen, y0: 0, y1: p.target }} height={300} xLabel="ход" yLabel="капитал" deps={[sim.done]}
            draw={(ctx, sc, pal) => {
              ctx.strokeStyle = pal.bad; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(sc.sx(0), sc.sy(0)); ctx.lineTo(sc.sx(maxLen), sc.sy(0)); ctx.stroke()
              ctx.strokeStyle = pal.good; ctx.beginPath(); ctx.moveTo(sc.sx(0), sc.sy(p.target)); ctx.lineTo(sc.sx(maxLen), sc.sy(p.target)); ctx.stroke(); ctx.setLineDash([])
              paths.current.forEach((path) => {
                const ruined = path[path.length - 1] <= 0
                ctx.strokeStyle = ruined ? pal.s[1] : pal.s[0]; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.2
                ctx.beginPath(); path.forEach((v, i) => (i ? ctx.lineTo(sc.sx(i), sc.sy(v)) : ctx.moveTo(sc.sx(i), sc.sy(v)))); ctx.stroke()
              })
              ctx.globalAlpha = 1
            }} />
          <div className="mt-1 flex gap-4 text-[11px] text-fg-2"><span style={{ color: 'var(--s1)' }}>━ дошёл до цели</span><span style={{ color: 'var(--s2)' }}>━ разорился</span></div>
        </Panel>
        <Panel title="Сходимость вероятности разорения"><ConvergenceChart history={s?.history ?? []} exact={ex.ruin} label="P(разорение)" /></Panel>
      </div>
      <Panel title="Распределение длительности игры">
        <Histogram bins={s?.durHist ?? []} height={200} xLabel="число ходов до конца" refLines={[{ v: ex.duration, label: 'E[T]' }]} />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'gamblers-ruin',
  name: 'Разорение игрока',
  category: 'montecarlo',
  type: 'stochastic',
  View,
  order: 5,
  summary: 'Случайное блуждание с поглощающими границами: дойдёт ли капитал до цели или до нуля? Даже малое преимущество казино решает всё.',
  paramsSchema: [
    { key: 'start', label: 'Начальный капитал i', kind: 'number', min: 1, max: 199, step: 1, integer: true, default: 10 },
    { key: 'target', label: 'Цель N', kind: 'number', min: 2, max: 200, step: 1, integer: true, default: 20 },
    { key: 'p', label: 'Вероятность выиграть ход p', kind: 'number', min: 0.3, max: 0.7, step: 0.001, default: 0.5 },
    { key: 'iterations', label: 'Игр', kind: 'number', min: 1000, max: 1000000, default: 20000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 5, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Честная монета', params: { start: 10, target: 20, p: 0.5 }, note: 'P(разорения) = 1 − i/N = 50%' },
    { name: 'Рулетка (18/38)', params: { start: 50, target: 100, p: 18 / 38 }, note: 'Шанс удвоить капитал ставками по 1 — всего ~0.5%' },
    { name: 'Небольшой перевес', params: { start: 10, target: 100, p: 0.52 } },
  ],
  exactAnswer: (p) => ruinExact(Math.min(p.start, p.target - 1), p.target, p.p).ruin,
  explanation: {
    what: 'Игрок с капиталом $i$ ставит по 1 до тех пор, пока не разорится (0) или не достигнет цели $N$. Каждый ход выигрывает с вероятностью $p$. Это случайное блуждание с двумя поглощающими границами; вероятность разорения находится из линейного рекуррентного уравнения $r_i = p\\,r_{i+1} + q\\,r_{i-1}$.',
    formulas: [
      { tex: 'r_i = \\frac{(q/p)^i - (q/p)^N}{1 - (q/p)^N},\\quad p\\ne q', caption: 'Вероятность разорения' },
      { tex: 'r_i = 1 - \\frac iN,\\quad p = q = \\tfrac12' },
      { tex: '\\mathbb E[T] = i(N-i)\\quad (p=\\tfrac12)', caption: 'Средняя длительность' },
    ],
    watch: 'Попробуйте пресет «Рулетка»: преимущество казино всего 5.3% на ставку, а шансы удвоить капитал падают почти до нуля — потому что игра длинная. На честной монете вероятность разорения линейна по стартовому капиталу. Гистограмма длительностей сильно скошена вправо.',
    applications: 'Управление рисками и банкроллом, вероятность дефолта (модели «расстояния до дефолта»), страховая математика (вероятность разорения страховщика — модель Крамера–Лундберга), биржевые стратегии со стоп-лоссом и тейк-профитом.',
  },
  preview(ctx, w, h, color, fg) {
    let a = 9; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    for (let k = 0; k < 6; k++) {
      let x = 10; ctx.strokeStyle = k % 2 ? fg : color; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(0, h / 2)
      for (let t = 1; t < 200 && x > 0 && x < 20; t++) { x += r() < 0.5 ? 1 : -1; ctx.lineTo((t / 200) * w, h - 4 - (x / 20) * (h - 8)) }
      ctx.stroke()
    }
  },
})
