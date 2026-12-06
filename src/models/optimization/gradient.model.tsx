import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Legend, Note, Panel } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { CanvasPlot } from '../../components/CanvasCharts'
import { tryCompile } from '../../lib/userFn'
import { drawColorField, drawContours, fieldValueAt, quantileLevels, sampleGrid } from '../../lib/contour'
import { CMAPS, cmapCss, type CmapName } from '../../lib/colormaps'
import { Colorbar } from '../../components/Colorbar'
import { D } from '../../details/common'
import { makeRng } from '../../lib/rng'
import { fmt } from '../../lib/format'

type P = { fn: string; expr: string; x0: number; y0: number; lr: number; lrAdam: number; beta: number; noise: number; steps: number; seed: number; gd: boolean; sgd: boolean; mom: boolean; adam: boolean; colorMode: string; cmap: string; gradField: boolean; stepColor: boolean }
type F2 = (x: number, y: number) => number
type Fn = { f: F2; g?: (x: number, y: number) => [number, number]; view: { x0: number; x1: number; y0: number; y1: number }; minima: [number, number][]; tex: string }

export const FUNCS: Record<string, Fn> = {
  rosenbrock: { f: (x, y) => (1 - x) ** 2 + 100 * (y - x * x) ** 2, g: (x, y) => [-2 * (1 - x) - 400 * x * (y - x * x), 200 * (y - x * x)], view: { x0: -2, x1: 2, y0: -1, y1: 3 }, minima: [[1, 1]], tex: '(1-x)^2 + 100\\,(y-x^2)^2' },
  himmelblau: { f: (x, y) => (x * x + y - 11) ** 2 + (x + y * y - 7) ** 2, g: (x, y) => [4 * x * (x * x + y - 11) + 2 * (x + y * y - 7), 2 * (x * x + y - 11) + 4 * y * (x + y * y - 7)], view: { x0: -5, x1: 5, y0: -5, y1: 5 }, minima: [[3, 2], [-2.805118, 3.131312], [-3.77931, -3.283186], [3.584428, -1.848126]], tex: '(x^2+y-11)^2 + (x+y^2-7)^2' },
  ravine: { f: (x, y) => 0.5 * (x * x + 25 * y * y), g: (x, y) => [x, 25 * y], view: { x0: -6, x1: 6, y0: -3, y1: 3 }, minima: [[0, 0]], tex: '\\tfrac12\\,(x^2 + 25\\,y^2)' },
}
const VIEW_CUSTOM = { x0: -4, x1: 4, y0: -4, y1: 4 }

export const METHODS = [
  { key: 'gd', name: 'GD', color: 'var(--s4)' },
  { key: 'sgd', name: 'SGD (шумный градиент)', color: 'var(--s5)' },
  { key: 'mom', name: 'Momentum', color: 'var(--s2)' },
  { key: 'adam', name: 'Adam', color: 'var(--s1)' },
] as const
type MKey = (typeof METHODS)[number]['key']

export function getFn(p: P): { fn?: Fn; error?: string } {
  if (p.fn !== 'custom') return { fn: FUNCS[p.fn] }
  const c = tryCompile(p.expr, ['x', 'y'])
  if (!c.fn) return { error: c.error }
  const f = c.fn as F2
  return { fn: { f, view: VIEW_CUSTOM, minima: [], tex: '' } }
}

export function optimize(fn: Fn, p: P, method: MKey) {
  const h = 1e-5
  const grad = fn.g ?? ((x: number, y: number): [number, number] => [(fn.f(x + h, y) - fn.f(x - h, y)) / (2 * h), (fn.f(x, y + h) - fn.f(x, y - h)) / (2 * h)])
  const rng = makeRng(p.seed)
  let x = p.x0, y = p.y0, vx = 0, vy = 0, mx = 0, my = 0, sx = 0, sy = 0
  const b1 = 0.9, b2 = 0.999, eps = 1e-8
  const path: [number, number][] = [[x, y]], vals: number[] = [fn.f(x, y)]
  let converged = -1
  for (let k = 1; k <= p.steps; k++) {
    let [gx, gy] = grad(x, y)
    if (method === 'sgd') { const s = p.noise; gx += s * rng.normal(); gy += s * rng.normal() }
    if (method === 'adam') {
      mx = b1 * mx + (1 - b1) * gx; my = b1 * my + (1 - b1) * gy
      sx = b2 * sx + (1 - b2) * gx * gx; sy = b2 * sy + (1 - b2) * gy * gy
      const c1 = 1 - b1 ** k, c2 = 1 - b2 ** k
      x -= (p.lrAdam * mx) / c1 / (Math.sqrt(sx / c2) + eps); y -= (p.lrAdam * my) / c1 / (Math.sqrt(sy / c2) + eps)
    } else if (method === 'mom') {
      vx = p.beta * vx - p.lr * gx; vy = p.beta * vy - p.lr * gy; x += vx; y += vy
    } else { x -= p.lr * gx; y -= p.lr * gy }
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return { path, vals, diverged: k, converged }
    path.push([x, y]); vals.push(fn.f(x, y))
    if (converged < 0 && method !== 'sgd' && Math.hypot(...grad(x, y)) < 1e-4) converged = k
  }
  return { path, vals, diverged: -1, converged }
}

function View({ params: p, setParams }: ViewProps<P>) {
  const { fn, error } = useMemo(() => getFn(p), [p.fn, p.expr])
  const runs = useMemo(() => fn ? METHODS.filter((m) => p[m.key]).map((m) => ({ ...m, ...optimize(fn, p, m.key) })) : [], [fn, p])
  const grid = useMemo(() => (fn ? sampleGrid(fn.f, fn.view, 110, 110) : null), [fn])
  const levels = useMemo(() => (grid ? quantileLevels(grid, 16) : []), [grid])
  const n = p.steps + 1
  const pb = usePlayback(n, { autoplay: true })
  const k = Math.min(pb.idx, n - 1)
  const curve = useMemo(() => {
    const stride = Math.max(1, Math.floor(n / 600)), rows: Record<string, number>[] = []
    const fmin = fn?.minima.length ? Math.min(...fn.minima.map(([a, b]) => fn.f(a, b))) : null
    for (let i = 0; i < n; i += stride) {
      const r: Record<string, number> = { k: i }
      for (const run of runs) if (i < run.vals.length) r[run.key] = fmin !== null ? Math.max(1e-14, run.vals[i] - fmin) : run.vals[i]
      rows.push(r)
    }
    return { rows, log: fmin !== null }
  }, [runs, n, fn])
  // поле градиента: стрелки ∇f на сетке, цвет по |∇f| (логарифмическая шкала)
  const field = useMemo(() => {
    if (!fn || !p.gradField) return null
    const h = 1e-5, g = fn.g ?? ((x: number, y: number): [number, number] => [(fn.f(x + h, y) - fn.f(x - h, y)) / (2 * h), (fn.f(x, y + h) - fn.f(x, y - h)) / (2 * h)])
    const N = 19, v = fn.view, out: { x: number; y: number; gx: number; gy: number; m: number }[] = []
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = v.x0 + ((i + 0.5) / N) * (v.x1 - v.x0), y = v.y0 + ((j + 0.5) / N) * (v.y1 - v.y0), [gx, gy] = g(x, y), m = Math.hypot(gx, gy)
      if (Number.isFinite(m)) out.push({ x, y, gx, gy, m })
    }
    const ms = out.map((a) => Math.log1p(a.m)), lo = Math.min(...ms), hi = Math.max(...ms)
    return { pts: out, t: (m: number) => (Math.log1p(m) - lo) / (hi - lo || 1), val: (t: number) => Math.expm1(lo + t * (hi - lo)) }
  }, [fn, p.gradField])
  if (!fn) return <Note tone="error">Ошибка в формуле: {error}</Note>
  const v = fn.view
  const cm = (CMAPS.some((c) => c.value === p.cmap) ? p.cmap : 'rainbow') as CmapName
  const colored = p.colorMode === 'map'
  return (
    <>
      <Panel><PlaybackBar pb={pb} n={n} label={`шаг ${k}`} /></Panel>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Panel title="Линии уровня и траектории (клик — новая стартовая точка)">
          <div className="mb-1"><Legend items={runs.map((r) => ({ label: r.name, color: r.color }))} /></div>
          <CanvasPlot view={v} height={460} square deps={[grid, runs, k]} cursor="crosshair" xLabel="x" yLabel="y"
            onClick={(x, y) => setParams({ x0: +x.toFixed(2), y0: +y.toFixed(2) })}
            onPointer={(x, y) => [`x = ${fmt(x, 3)}, y = ${fmt(y, 3)}`, `f = ${fmt(fn.f(x, y), 4)}`]}
            draw={(ctx, sc, pal) => {
              if (grid) { if (colored) drawColorField(ctx, grid, sc, (t) => cmapCss(cm, t), levels); else drawContours(ctx, grid, sc, pal.s[0], pal.fg3, levels) }
              if (field) {
                const L = Math.min(Math.abs(sc.sx(v.x1) - sc.sx(v.x0)), Math.abs(sc.sy(v.y1) - sc.sy(v.y0))) / 19 * 0.42
                for (const a of field.pts) {
                  const X = sc.sx(a.x), Y = sc.sy(a.y), ux = a.gx / (a.m || 1), uy = -a.gy / (a.m || 1)
                  ctx.strokeStyle = ctx.fillStyle = cmapCss(colored ? 'viridis' : cm, field.t(a.m)); ctx.lineWidth = 1.4
                  ctx.beginPath(); ctx.moveTo(X - ux * L, Y - uy * L); ctx.lineTo(X + ux * L, Y + uy * L); ctx.stroke()
                  const ang = Math.atan2(uy, ux); ctx.beginPath(); ctx.moveTo(X + ux * L, Y + uy * L)
                  ctx.lineTo(X + ux * L - 5 * Math.cos(ang - 0.45), Y + uy * L - 5 * Math.sin(ang - 0.45)); ctx.lineTo(X + ux * L - 5 * Math.cos(ang + 0.45), Y + uy * L - 5 * Math.sin(ang + 0.45)); ctx.fill()
                }
              }
              ctx.fillStyle = pal.fg; ctx.font = '14px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
              for (const [a, b] of fn.minima) ctx.fillText('★', sc.sx(a), sc.sy(b))
              for (const r of runs) {
                const col = r.color.startsWith('var') ? pal.s[+r.color.match(/\d+/)![0] - 1] : r.color
                const upto = Math.min(k, r.path.length - 1)
                ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath()
                for (let i = 0; i <= upto; i++) { const X = sc.sx(r.path[i][0]), Y = sc.sy(r.path[i][1]); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
                ctx.stroke()
                if (p.stepColor) {
                  const every = Math.max(1, Math.floor(r.path.length / 400))
                  for (let i = 0; i <= upto; i += every) { ctx.fillStyle = cmapCss(cm, i / Math.max(1, p.steps)); ctx.beginPath(); ctx.arc(sc.sx(r.path[i][0]), sc.sy(r.path[i][1]), 2.6, 0, 7); ctx.fill() }
                }
                const [cx, cy] = r.path[upto]
                ctx.fillStyle = col; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2
                ctx.beginPath(); ctx.arc(sc.sx(cx), sc.sy(cy), 5, 0, 7); ctx.fill(); ctx.stroke()
              }
              ctx.fillStyle = pal.fg; ctx.beginPath(); ctx.arc(sc.sx(p.x0), sc.sy(p.y0), 4, 0, 7); ctx.fill()
            }} />
          {(colored || field || p.stepColor) && grid && (
            <div className="mt-2 space-y-1.5">
              {colored && <Colorbar name={cm} label="f(x, y)" value={(t) => fieldValueAt(grid, t)} fmt={(x) => fmt(x, 2)} />}
              {field && <Colorbar name={colored ? 'viridis' : cm} label="|∇f|" value={field.val} fmt={(x) => fmt(x, 2)} />}
              {p.stepColor && <Colorbar name={cm} label="шаг" value={(t) => t * p.steps} fmt={(x) => String(Math.round(x))} />}
            </div>
          )}
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title="Итог по методам" bodyClass="p-0">
            <table className="w-full text-xs">
              <thead className="text-left text-[11px] uppercase tracking-wide text-fg-3"><tr><th className="px-3 py-2 font-medium">метод</th><th className="px-2 font-medium">сейчас (x, y)</th><th className="px-2 font-medium">f</th><th className="px-3 text-right font-medium">сошёлся</th></tr></thead>
              <tbody>{runs.map((r) => {
                const i = Math.min(k, r.path.length - 1)
                return (
                  <tr key={r.key} className="border-t border-line">
                    <td className="px-3 py-2"><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: r.color }} />{r.name}</td>
                    <td className="num px-2">{fmt(r.path[i][0], 4)}, {fmt(r.path[i][1], 4)}</td>
                    <td className="num px-2">{fmt(r.vals[i], 4)}</td>
                    <td className="num px-3 text-right">{r.diverged > 0 ? <span className="text-bad">разошёлся на {r.diverged}</span> : r.converged > 0 ? `за ${r.converged} шаг.` : r.key === 'sgd' ? 'шумит' : 'нет'}</td>
                  </tr>
                )
              })}</tbody>
            </table>
          </Panel>
          <Panel title={curve.log ? 'f − f_min по итерациям (лог. шкала)' : 'f по итерациям'} actions={<CsvButton rows={() => curve.rows} />}>
            <LineChartBox data={curve.rows} x="k" height={250} xLabel="итерация" logY={curve.log} yDomain={curve.log ? [1e-12, 'auto'] : undefined}
              series={runs.map((r) => ({ key: r.key, name: r.name, color: r.color }))} legend={false} refX={[{ v: k, color: 'var(--fg-3)' }]} />
          </Panel>
        </div>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'gradient-descent',
  name: 'Градиентный спуск',
  category: 'optimization',
  type: 'dynamic',
  View,
  order: 1,
  summary: 'GD, SGD, Momentum и Adam на функциях Розенброка, Химмельблау и своих: линии уровня, траектории и скорость сходимости.',
  paramsSchema: [
    { key: 'fn', label: 'Функция', kind: 'select', default: 'rosenbrock', options: [{ value: 'rosenbrock', label: 'Розенброк (банан)' }, { value: 'himmelblau', label: 'Химмельблау (4 минимума)' }, { value: 'ravine', label: 'Овраг x² + 25y²' }, { value: 'custom', label: 'Своя f(x, y)' }] },
    { key: 'expr', label: 'f(x, y) =', kind: 'text', default: 'sin(x) * cos(y) + 0.05 * (x^2 + y^2)', showIf: (p) => p.fn === 'custom', hint: 'Синтаксис mathjs: ^, sin, exp, sqrt… Область −4…4' },
    { key: 'x0', label: 'Старт x₀', kind: 'number', min: -5, max: 5, step: 0.01, default: -1.5 },
    { key: 'y0', label: 'Старт y₀', kind: 'number', min: -5, max: 5, step: 0.01, default: 2 },
    { key: 'lr', label: 'Шаг η (GD, SGD, Momentum)', kind: 'number', min: 1e-5, max: 1, step: 1e-5, default: 0.001, log: true },
    { key: 'lrAdam', label: 'Шаг η для Adam', kind: 'number', min: 1e-4, max: 1, step: 1e-4, default: 0.05, log: true },
    { key: 'beta', label: 'Инерция β (Momentum)', kind: 'number', min: 0, max: 0.99, step: 0.01, default: 0.9 },
    { key: 'noise', label: 'Шум градиента (SGD)', kind: 'number', min: 0, max: 2, step: 0.05, default: 0.3 },
    { key: 'steps', label: 'Итераций', kind: 'number', min: 50, max: 10000, step: 50, default: 2000, log: true, integer: true },
    { key: 'gd', label: 'Показать GD', kind: 'boolean', default: true },
    { key: 'sgd', label: 'Показать SGD', kind: 'boolean', default: true },
    { key: 'mom', label: 'Показать Momentum', kind: 'boolean', default: true },
    { key: 'adam', label: 'Показать Adam', kind: 'boolean', default: true },
    { key: 'colorMode', label: 'Раскраска', kind: 'select', default: 'classic', options: [{ value: 'classic', label: 'Как было (синие линии уровня)' }, { value: 'map', label: 'Цветная заливка по f(x, y)' }],
      details: D('Как раскрашивать плоскость: прежний вид (одноцветные линии уровня) или заливка цветом по значению функции, как в учебниках матанализа.', 'Не число.', 'Не число.', '«Цветная заливка» сразу показывает, где низины (синий) и вершины (красный).', 'Как физическая карта: синие низменности, зелёные равнины, коричневые горы.', 't = \\frac{\\ln(1 + \\hl{f} - f_{\\min})}{\\ln(1 + f_{\\max} - f_{\\min})}') },
    { key: 'cmap', label: 'Цветовая карта', kind: 'select', default: 'rainbow', options: CMAPS, showIf: (q) => q.colorMode === 'map' || Boolean(q.gradField) || Boolean(q.stepColor),
      details: D('Палитра для заливки, поля градиента и окраски шагов. Rainbow: синий (минимум) → зелёный → жёлтый → красный (максимум).', 'Не число.', 'Не число.', 'Viridis и Plasma читаются и при дальтонизме и при печати в ч/б; Turbo — яркая «радуга» без провалов; Coolwarm — для отклонений от середины.', 'Rainbow — классика тепловых карт, Viridis — стандарт научной графики (matplotlib).', '\\text{цвет} = \\hl{\\mathrm{cmap}}(t),\\ t \\in [0, 1]') },
    { key: 'gradField', label: 'Поле градиента ∇f', kind: 'boolean', default: false,
      details: D('Стрелки ∇f на сетке: направление самого быстрого роста функции. Цвет — длина |∇f| (крутизна склона).', 'Включено — видно, куда «тянет» каждую точку и где склоны круче.', 'Выключено — чистый график.', 'Спуск идёт против стрелок; там, где цвет стрелок соответствует началу шкалы (|∇f|≈0), — минимумы, максимумы или сёдла.', 'Как стрелки течения воды на карте, только вверх по склону.', '\\nabla f = \\Big(\\frac{\\partial f}{\\partial x}, \\frac{\\partial f}{\\partial y}\\Big),\\ \\hl{|\\nabla f|}') },
    { key: 'stepColor', label: 'Окраска точек по номеру шага', kind: 'boolean', default: false,
      details: D('Ставит на траекторию точки, окрашенные по номеру итерации: от первого шага (начало шкалы) до последнего.', 'Включено — видно, где метод «топчется» (много точек одного цвета) и где летит.', 'Выключено — сплошные линии, как раньше.', 'Удобно сравнивать скорость методов: у Adam цвета меняются быстрее у минимума.', 'Как следы на снегу с отметкой времени.', 'x^{(\\hl{k})},\\ \\text{цвет} = \\mathrm{cmap}(\\hl{k}/K)') },
    { key: 'seed', label: 'Seed (шум SGD)', kind: 'number', min: 1, max: 9999, step: 1, default: 1 },
  ],
  presets: [
    { name: 'Банан Розенброка', params: { fn: 'rosenbrock', x0: -1.5, y0: 2, lr: 0.001, lrAdam: 0.05, beta: 0.9, steps: 2000 }, note: 'GD ползёт по дну оврага, Momentum и Adam быстрее' },
    { name: 'Химмельблау', params: { fn: 'himmelblau', x0: -0.3, y0: -0.9, lr: 0.01, lrAdam: 0.1, beta: 0.8, steps: 400 }, note: 'Разные методы находят разные минимумы' },
    { name: 'Слишком большой шаг', params: { fn: 'ravine', x0: -5, y0: 2, lr: 0.079, lrAdam: 0.3, beta: 0.5, steps: 200 }, note: 'η близко к 2/L = 0.08 — GD зигзагом по оврагу' },
  ],
  explanation: {
    what: 'Ищем минимум функции, двигаясь против градиента — направления быстрейшего роста. Обычный **GD** делает шаг $\\eta\\nabla f$. **SGD** использует зашумлённую оценку градиента (как при обучении на мини-батчах). **Momentum** накапливает «скорость» и проскакивает узкие овраги. **Adam** делит шаг на скользящую оценку масштаба градиента по каждой координате — поэтому шаг почти не зависит от крутизны.',
    formulas: [
      { tex: 'x_{k+1} = x_k - \\eta\\,\\nabla f(x_k)', caption: 'Градиентный спуск' },
      { tex: 'v_{k+1} = \\beta v_k - \\eta\\nabla f(x_k),\\quad x_{k+1}=x_k+v_{k+1}', caption: 'Momentum (тяжёлый шарик)' },
      { tex: 'm_k=\\beta_1 m + (1-\\beta_1)g,\; s_k=\\beta_2 s+(1-\\beta_2)g^2,\; x_{k+1}=x_k-\\eta\\frac{\\hat m_k}{\\sqrt{\\hat s_k}+\\varepsilon}', caption: 'Adam' },
      { tex: '\\eta < \\frac{2}{L}', caption: 'Условие устойчивости GD (L — наибольшая кривизна)' },
    ],
    watch: 'На Розенброке GD быстро падает в изогнутый овраг и затем очень медленно ползёт по его дну к $(1,1)$. В «овраге» с кривизнами 1 и 25 шаг $\\eta$ ограничен большой кривизной (≤ 0.08), и по пологому направлению GD почти стоит — это плохая обусловленность. Увеличьте $\\eta$ — и GD разойдётся. Кликните по карте, чтобы запустить из другой точки.',
    applications: 'Обучение нейросетей (SGD, Adam — стандарт), логистическая регрессия, подбор параметров моделей, физическое моделирование (минимизация энергии), калибровка финансовых моделей.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.strokeStyle = fg; ctx.globalAlpha = 0.35; ctx.lineWidth = 1
    for (let r = 1; r <= 4; r++) { ctx.beginPath(); ctx.ellipse(w / 2, h / 2, r * w * 0.11, r * h * 0.08, 0.4, 0, 7); ctx.stroke() }
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath()
    let x = -4, y = 3
    for (let i = 0; i < 25; i++) { const X = w / 2 + x * w * 0.11, Y = h / 2 + y * h * 0.08; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); x -= 0.15 * x; y -= 0.9 * y * (i % 2 ? 1 : 1.9) }
    ctx.stroke()
  },
})
