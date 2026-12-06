import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { Button, CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { CanvasPlot } from '../../components/CanvasCharts'
import { LineChartBox, ScatterBox } from '../../components/charts'
import { Steps } from '../../components/Formula'
import { makeRng } from '../../lib/rng'
import { polyfit, polyval, tInv } from '../../lib/stats'
import { fmt } from '../../lib/format'

type P = { points: string; degree: number; showResid: boolean }
type Pt = [number, number]

const parsePts = (s: string): Pt[] => s.split(';').map((q) => q.split(',').map(Number) as Pt).filter((q) => q.length === 2 && q.every(Number.isFinite))
const ser = (pts: Pt[]) => pts.map(([x, y]) => `${+x.toFixed(3)},${+y.toFixed(3)}`).join(';')
function gen(f: (x: number) => number, n: number, noise: number, seed: number) {
  const r = makeRng(seed)
  return ser(Array.from({ length: n }, () => { const x = 0.5 + r() * 9; return [x, Math.min(9.9, Math.max(0.1, f(x) + noise * r.normal()))] as Pt }))
}
const SX = (x: number) => (x - 5) / 5 // масштаб для устойчивости полиномиальной регрессии

export function fit(pts: Pt[], d: number) {
  const xs = pts.map((p) => SX(p[0])), ys = pts.map((p) => p[1])
  const c = polyfit(xs, ys, d)
  if (!c) return null
  const pred = xs.map((x) => polyval(c, x))
  const my = ys.reduce((a, b) => a + b, 0) / ys.length
  const sst = ys.reduce((s, y) => s + (y - my) ** 2, 0), sse = ys.reduce((s, y, i) => s + (y - pred[i]) ** 2, 0)
  const n = pts.length
  return { c, pred, r2: 1 - sse / sst, adj: 1 - (sse / Math.max(1, n - d - 1)) / (sst / (n - 1)), mse: sse / n, sse }
}
function loocv(pts: Pt[], d: number) {
  if (pts.length <= d + 2) return NaN
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const rest = pts.filter((_, j) => j !== i)
    const f = fit(rest, d); if (!f) return NaN
    s += (pts[i][1] - polyval(f.c, SX(pts[i][0]))) ** 2
  }
  return s / pts.length
}

function View({ params: p, setParams }: ViewProps<P>) {
  const pts = useMemo(() => parsePts(p.points), [p.points])
  const d = Math.min(p.degree, Math.max(1, pts.length - 1))
  const f = useMemo(() => (pts.length >= 2 ? fit(pts, d) : null), [pts, d])
  const cv = useMemo(() => Array.from({ length: 10 }, (_, i) => ({ degree: i + 1, train: fit(pts, i + 1)?.mse ?? NaN, cv: loocv(pts, i + 1) })).filter((r) => r.degree < pts.length), [pts])
  const best = cv.filter((r) => Number.isFinite(r.cv)).reduce((m, r) => (r.cv < m.cv ? r : m), { degree: 1, cv: Infinity, train: 0 })
  // линейная регрессия в исходных координатах для пошагового объяснения
  const lin = useMemo(() => {
    const n = pts.length; if (n < 3) return null
    const mx = pts.reduce((s, q) => s + q[0], 0) / n, my = pts.reduce((s, q) => s + q[1], 0) / n
    const sxy = pts.reduce((s, q) => s + (q[0] - mx) * (q[1] - my), 0), sxx = pts.reduce((s, q) => s + (q[0] - mx) ** 2, 0)
    const b = sxy / sxx, a = my - b * mx
    const se2 = pts.reduce((s, q) => s + (q[1] - a - b * q[0]) ** 2, 0) / (n - 2)
    const seB = Math.sqrt(se2 / sxx)
    return { n, mx, my, sxy, sxx, a, b, seB, t: b / seB, ci: tInv(0.975, n - 2) * seB }
  }, [pts])
  const click = (x: number, y: number) => {
    const near = pts.findIndex((q) => Math.hypot(q[0] - x, q[1] - y) < 0.25)
    setParams({ points: ser(near >= 0 ? pts.filter((_, i) => i !== near) : [...pts, [x, y]]) })
  }
  const resid = f ? pts.map((q, i) => ({ x: q[0], resid: q[1] - f.pred[i] })).sort((a, b) => a.x - b.x) : []
  return (
    <>
      <StatsCard items={[
        { label: 'R²', value: f ? fmt(f.r2, 4) : '—', tone: 'accent', hint: f ? `скорр. R² = ${fmt(f.adj, 4)}` : undefined },
        { label: 'MSE (обучение)', value: f ? fmt(f.mse, 4) : '—' },
        { label: 'LOO-CV ошибка', value: fmt(cv.find((r) => r.degree === d)?.cv ?? NaN, 4), hint: `лучшая степень по CV: ${best.degree}` },
        { label: 'Точек', value: pts.length },
        ...(lin ? [{ label: 'Прямая МНК', value: `y = ${fmt(lin.a, 3)} + ${fmt(lin.b, 3)}x`, hint: `наклон ±${fmt(lin.ci, 3)} (95%)` }] : []),
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title={`Данные и полином степени ${d}`} actions={<>
          <Button onClick={() => setParams({ points: '' })}>Очистить</Button>
          <Button onClick={() => setParams({ points: gen((x) => 1 + 0.7 * x, 25, 0.9, Math.floor(Math.random() * 1e6)) })}>Случайные</Button>
          <CsvButton rows={() => pts.map((q, i) => ({ x: q[0], y: q[1], fitted: f?.pred[i] ?? '', residual: f ? q[1] - f.pred[i] : '' }))} />
        </>}>
          <CanvasPlot view={{ x0: 0, x1: 10, y0: 0, y1: 10 }} height={400} xLabel="x" yLabel="y" cursor="crosshair" deps={[pts, f, p.showResid]} onClick={click}
            onPointer={(x, y) => [`x = ${fmt(x, 2)}, y = ${fmt(y, 2)}`, f ? `ŷ = ${fmt(polyval(f.c, SX(x)), 3)}` : 'клик — добавить точку']}
            draw={(ctx, sc, pal) => {
              if (f && p.showResid) { ctx.strokeStyle = pal.s[1]; ctx.lineWidth = 1; pts.forEach((q, i) => { ctx.beginPath(); ctx.moveTo(sc.sx(q[0]), sc.sy(q[1])); ctx.lineTo(sc.sx(q[0]), sc.sy(f.pred[i])); ctx.stroke() }) }
              if (f) { ctx.strokeStyle = pal.fg; ctx.lineWidth = 2.5; ctx.beginPath(); for (let i = 0; i <= 400; i++) { const x = (i / 400) * 10; const y = polyval(f.c, SX(x)); i ? ctx.lineTo(sc.sx(x), sc.sy(y)) : ctx.moveTo(sc.sx(x), sc.sy(y)) } ctx.stroke() }
              pts.forEach((q) => { ctx.fillStyle = pal.s[0]; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sc.sx(q[0]), sc.sy(q[1]), 5, 0, 7); ctx.fill(); ctx.stroke() })
            }} />
          <div className="mt-1 text-[11px] text-fg-3">Клик по пустому месту — добавить точку, клик по точке — удалить. Оранжевые отрезки — остатки.</div>
          {pts.length < 2 && <Note>Добавьте хотя бы 2 точки.</Note>}
        </Panel>
        <div className="space-y-4">
          <Panel title="Переобучение: ошибка vs степень">
            <LineChartBox data={cv} x="degree" height={200} logY xLabel="степень полинома" series={[{ key: 'train', name: 'на обучении', dot: true }, { key: 'cv', name: 'кросс-валидация (LOO)', dot: true }]} refX={[{ v: d, color: 'var(--accent)' }]} xFmt={(v) => String(v)} />
          </Panel>
          <Panel title="Остатки">
            <ScatterBox data={resid} x="x" y="resid" height={150} line={resid.length ? [{ x: resid[0].x, y: 0 }, { x: resid[resid.length - 1].x, y: 0 }] : undefined} />
          </Panel>
        </div>
      </div>
      {lin && (
        <Panel title="Пошаговый расчёт (линейная регрессия)">
          <Steps steps={[
            { title: 'Средние', tex: `\\bar x = ${fmt(lin.mx, 4)},\\quad \\bar y = ${fmt(lin.my, 4)},\\quad n = ${lin.n}` },
            { title: 'Наклон из нормальных уравнений', tex: `\\hat\\beta_1 = \\frac{\\sum (x_i-\\bar x)(y_i-\\bar y)}{\\sum (x_i - \\bar x)^2} = \\frac{${fmt(lin.sxy, 4)}}{${fmt(lin.sxx, 4)}} = ${fmt(lin.b, 4)}` },
            { title: 'Свободный член', tex: `\\hat\\beta_0 = \\bar y - \\hat\\beta_1\\bar x = ${fmt(lin.a, 4)}` },
            { title: 'Значимость наклона', text: `Стандартная ошибка $SE(\\hat\\beta_1) = ${fmt(lin.seB, 4)}$, $t = ${fmt(lin.t, 3)}$ при ${lin.n - 2} степенях свободы.` },
            { title: 'Полином степени d', text: `Для степени ${d} решается та же задача МНК с признаками $1, x, x^2, \\ldots, x^d$ (x предварительно масштабирован в [−1, 1] для численной устойчивости). Чем выше степень, тем меньше ошибка на обучении — но ошибка кросс-валидации растёт: модель начинает запоминать шум.` },
          ]} />
        </Panel>
      )}
    </>
  )
}

export const model = defineModel<P>({
  id: 'regression',
  name: 'Линейная и полиномиальная регрессия',
  category: 'stats',
  type: 'analytic',
  View,
  order: 4,
  summary: 'Кликайте точки на плоскости — получите МНК-прямую, R², остатки. Поднимите степень полинома и посмотрите на переобучение.',
  paramsSchema: [
    { key: 'points', label: 'Точки', kind: 'text', hidden: true, default: gen((x) => 1 + 0.7 * x, 25, 0.9, 1) },
    { key: 'degree', label: 'Степень полинома', kind: 'number', min: 1, max: 10, step: 1, integer: true, default: 1 },
    { key: 'showResid', label: 'Показывать остатки', kind: 'boolean', default: true },
  ],
  presets: [
    { name: 'Линейная зависимость', params: { points: gen((x) => 1 + 0.7 * x, 25, 0.9, 1), degree: 1 } },
    { name: 'Парабола', params: { points: gen((x) => 0.35 * (x - 5) ** 2 + 1.5, 30, 0.6, 2), degree: 2 }, note: 'Прямая не справляется — посмотрите на остатки (U-форма)' },
    { name: 'Переобучение', params: { points: gen((x) => 5 + 2.5 * Math.sin(x / 1.6), 12, 0.7, 3), degree: 9 }, note: '12 точек и степень 9: R² ≈ 1, но кривая безумна между точками' },
  ],
  explanation: {
    what: 'Метод наименьших квадратов подбирает коэффициенты так, чтобы сумма квадратов остатков (вертикальных расстояний от точек до кривой) была минимальной. Для полинома степени $d$ это всё ещё **линейная** регрессия — линейная по коэффициентам, с признаками $x, x^2, \\ldots$\n\n$R^2$ показывает долю объяснённой дисперсии, но он всегда растёт со сложностью модели. Честную оценку даёт кросс-валидация: каждую точку предсказываем моделью, обученной без неё (leave-one-out).',
    formulas: [
      { tex: '\\hat\\beta = \\arg\\min_\\beta \\sum_i \\big(y_i - \\beta_0 - \\beta_1 x_i - \\ldots - \\beta_d x_i^d\\big)^2 = (X^\\top X)^{-1}X^\\top y' },
      { tex: 'R^2 = 1 - \\frac{\\sum (y_i - \\hat y_i)^2}{\\sum (y_i - \\bar y)^2},\\qquad R^2_{adj} = 1 - (1-R^2)\\frac{n-1}{n-d-1}' },
      { tex: '\\mathrm{CV}_{LOO} = \\frac1n\\sum_i \\big(y_i - \\hat y_{-i}(x_i)\\big)^2' },
    ],
    watch: 'Двигайте степень: ошибка на обучении (синяя) монотонно падает, а кросс-валидационная (оранжевая) сначала падает, потом взлетает — это и есть переобучение, компромисс смещения и дисперсии. Хороший признак правильной модели — остатки без структуры; U-образные остатки у прямой на параболе говорят о пропущенной нелинейности. Один выброс, добавленный кликом в угол, заметно поворачивает прямую.',
    applications: 'Прогнозирование продаж и спроса, эконометрика, калибровка датчиков, оценка эффектов в научных исследованиях, базовая модель машинного обучения; выбор сложности модели через кросс-валидацию — стандарт в ML.',
  },
  preview(ctx, w, h, color, fg) {
    let a = 4; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 25; i++) { const x = r(), y = 0.2 + 0.6 * x + (r() - 0.5) * 0.25; ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(10 + x * (w - 20), h - 6 - y * (h - 12), 2.5, 0, 7); ctx.fill() }
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(10, h - 6 - 0.2 * (h - 12)); ctx.lineTo(w - 10, h - 6 - 0.8 * (h - 12)); ctx.stroke()
  },
})
