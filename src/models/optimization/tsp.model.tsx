import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Legend, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { CanvasPlot } from '../../components/CanvasCharts'
import { fmt, pct } from '../../lib/format'
import { makeCities, type Layout } from './tsp.compute'

const kFmt = (v: number) => (v >= 999500 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)))

type P = { n: number; layout: string; T0: number; T1: number; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  const cities = useMemo(() => makeCities(p.n, p.layout as Layout, p.seed), [p.n, p.layout, p.seed])
  const sim = useSim('tsp', { n: p.n, layout: p.layout, T0: p.T0, T1: p.T1, seed: p.seed, total: p.iterations }, p.iterations, () => {})
  const s = sim.snap
  const exactCircle = p.layout === 'circle' ? 2 * p.n * 0.45 * Math.sin(Math.PI / p.n) : null
  const k = Math.ceil(Math.sqrt(p.n)), gridOpt = p.layout === 'grid' && p.n === k * k && k % 2 === 0 ? p.n * (0.9 / (k - 1)) : null
  const exact = exactCircle ?? gridOpt
  const bhh = 0.7124 * Math.sqrt(p.n * 1) // асимптотика Бирдвуда–Хэммерсли–Холтона для U[0,1]²
  const drawTour = (tour: number[] | undefined) => (ctx: CanvasRenderingContext2D, sc: any, pal: any) => {
    if (tour && tour.length === cities.length) {
      ctx.strokeStyle = pal.s[0]; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.beginPath()
      tour.forEach((c, i) => { const [x, y] = cities[c]; i ? ctx.lineTo(sc.sx(x), sc.sy(y)) : ctx.moveTo(sc.sx(x), sc.sy(y)) }); ctx.closePath(); ctx.stroke()
    }
    for (const [x, y] of cities) { ctx.fillStyle = pal.fg; ctx.strokeStyle = pal.surface; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sc.sx(x), sc.sy(y), 3.5, 0, 7); ctx.fill(); ctx.stroke() }
  }
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.best ?? []).map((c: number, i: number) => ({ order: i, city: c, x: cities[c][0], y: cities[c][1] }))} label="CSV лучшего маршрута" />} /></Panel>
      <StatsCard items={[
        { label: 'Лучшая длина', value: s ? fmt(s.bestL, 5) : '—', tone: 'accent', hint: exact ? `оптимум ${fmt(exact, 5)} · отклонение ${s ? pct(s.bestL / exact - 1, 2) : '—'}` : undefined },
        { label: 'Текущая длина', value: s ? fmt(s.L, 5) : '—' },
        { label: 'Температура T', value: s ? fmt(s.T, 3) : fmt(p.T0, 3) },
        { label: 'Ближайший сосед (жадно)', value: s ? fmt(s.nn, 5) : '—', hint: s ? (s.nn - s.bestL > 1e-9 ? `отжиг лучше на ${pct(1 - s.bestL / s.nn, 1)}` : "отжиг не лучше жадного") : undefined },
        { label: p.layout === 'random' ? 'Оценка BHH ≈ 0.7124·√n' : 'Городов', value: p.layout === 'random' ? fmt(bhh, 4) : String(p.n), hint: p.layout === 'random' ? 'при n → ∞; при малых n края удлиняют маршрут' : undefined },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Текущий маршрут (анимация отжига)">
          <CanvasPlot view={{ x0: -0.02, x1: 1.02, y0: -0.02, y1: 1.02 }} height={400} square deps={[s, cities]} draw={drawTour(s?.tour)} />
        </Panel>
        <Panel title="Лучший найденный маршрут">
          <CanvasPlot view={{ x0: -0.02, x1: 1.02, y0: -0.02, y1: 1.02 }} height={400} square deps={[s, cities]} draw={drawTour(s?.best)} />
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Длина маршрута" actions={<CsvButton rows={() => s?.hist ?? []} />}>
          <LineChartBox xFmt={kFmt} data={s?.hist ?? []} x="k" height={230} xLabel="итерация"
            series={[{ key: 'L', name: 'текущая', color: 'var(--s1)', width: 1.5 }, { key: 'best', name: 'лучшая', color: 'var(--s2)' }]}
            refY={exact ? [{ v: exact, label: 'оптимум' }] : []} />
        </Panel>
        <Panel title="Температура и доля принятых ходов">
          <div className="mb-1"><Legend items={[{ label: 'T (лог. шкала)', color: 'var(--s4)' }, { label: 'доля принятых 2-opt ходов', color: 'var(--s3)' }]} /></div>
          <LineChartBox xFmt={kFmt} data={s?.hist ?? []} x="k" height={110} logY series={[{ key: 'T', name: 'T', color: 'var(--s4)' }]} legend={false} />
          <LineChartBox xFmt={kFmt} data={s?.hist ?? []} x="k" height={110} yDomain={[0, 1]} xLabel="итерация" series={[{ key: 'acc', name: 'принято', color: 'var(--s3)' }]} legend={false} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'tsp-annealing',
  name: 'Отжиг: задача коммивояжёра',
  category: 'optimization',
  type: 'stochastic',
  View,
  order: 4,
  summary: 'Имитация отжига ищет кратчайший замкнутый маршрут через города: 2-opt ходы, критерий Метрополиса, охлаждение.',
  paramsSchema: [
    { key: 'n', label: 'Городов', kind: 'number', min: 5, max: 300, step: 1, default: 60, integer: true },
    { key: 'layout', label: 'Расположение', kind: 'select', default: 'random', options: [{ value: 'random', label: 'случайно' }, { value: 'clusters', label: 'кластеры' }, { value: 'circle', label: 'окружность (оптимум известен)' }, { value: 'grid', label: 'решётка' }] },
    { key: 'T0', label: 'Начальная температура T₀', kind: 'number', min: 0.001, max: 2, step: 0.001, default: 0.3, log: true },
    { key: 'T1', label: 'Конечная температура', kind: 'number', min: 1e-5, max: 0.1, step: 1e-5, default: 0.0005, log: true },
    { key: 'iterations', label: 'Итераций', kind: 'number', min: 10000, max: 10000000, step: 10000, default: 1000000, log: true },
    { key: 'seed', label: 'Seed', kind: 'number', min: 1, max: 9999, step: 1, default: 5 },
  ],
  presets: [
    { name: '60 случайных городов', params: { n: 60, layout: 'random', T0: 0.3, T1: 0.0005, iterations: 1000000 } },
    { name: 'Окружность (проверка)', params: { n: 40, layout: 'circle', T0: 0.3, T1: 0.0005, iterations: 500000 }, note: 'Оптимум — многоугольник, длина 2nR·sin(π/n)' },
    { name: 'Быстрая закалка', params: { n: 100, layout: 'clusters', T0: 0.005, T1: 0.00001, iterations: 200000 }, note: 'Слишком холодно с самого начала — застреваем в локальном минимуме' },
  ],
  explanation: {
    what: 'Коммивояжёру нужно объехать все города и вернуться, пройдя минимальный путь. Число маршрутов $(n-1)!/2$ — перебор невозможен уже при $n\\approx 20$. **Имитация отжига** случайно предлагает изменение маршрута (2-opt: развернуть кусок пути) и принимает его, если путь стал короче, а если длиннее — с вероятностью $e^{-\\Delta/T}$. Пока температура высокая, алгоритм свободно «прыгает» и не застревает; при медленном охлаждении он оседает в очень хорошем решении — как металл при отжиге.',
    formulas: [
      { tex: 'P(\\text{принять}) = \\min\\big(1,\\; e^{-\\Delta L / T}\\big)', caption: 'Критерий Метрополиса' },
      { tex: 'T_k = T_0\\,\\Big(\\frac{T_{\\text{end}}}{T_0}\\Big)^{k/K}', caption: 'Геометрическое охлаждение' },
      { tex: '\\Delta L = d(a,c) + d(b,e) - d(a,b) - d(c,e)', caption: '2-opt: изменение длины за O(1)' },
      { tex: 'L^*_n \\approx 0.7124\\sqrt{nA}', caption: 'Асимптотика Бирдвуда–Хэммерсли–Холтона' },
    ],
    watch: 'В начале маршрут хаотичен и текущая длина скачет; доля принятых ходов высокая. С охлаждением пересечения исчезают (оптимальный маршрут на плоскости никогда себя не пересекает), доля принятых ходов падает к нулю. На окружности отжиг должен найти точный оптимум. При слишком быстром охлаждении результат хуже — сравните с жадным «ближайшим соседом».',
    applications: 'Логистика и маршрутизация доставки, сверление печатных плат, размещение элементов на микросхемах (VLSI), расписания, секвенирование ДНК; отжиг — общий метод глобальной оптимизации.',
  },
  preview(ctx, w, h, color, fg) {
    const pts = makeCities(14, 'random', 3)
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath()
    const c = [0.5, 0.5], ord = pts.map((q, i) => [Math.atan2(q[1] - c[1], q[0] - c[0]), i]).sort((a, b) => a[0] - b[0]).map((q) => q[1])
    ord.forEach((i, k) => { const [x, y] = pts[i]; k ? ctx.lineTo(4 + x * (w - 8), 4 + y * (h - 8)) : ctx.moveTo(4 + x * (w - 8), 4 + y * (h - 8)) }); ctx.closePath(); ctx.stroke()
    ctx.fillStyle = fg; for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(4 + x * (w - 8), 4 + y * (h - 8), 2.5, 0, 7); ctx.fill() }
  },
})
