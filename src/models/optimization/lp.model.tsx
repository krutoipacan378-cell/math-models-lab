import { useMemo } from 'react'
import { compile } from 'mathjs'
import { defineModel, type ViewProps } from '../types'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { CanvasPlot } from '../../components/CanvasCharts'
import { Steps } from '../../components/Formula'
import { fmt } from '../../lib/format'
import { CMAPS, cmapCss, type CmapName } from '../../lib/colormaps'
import { Colorbar } from '../../components/Colorbar'
import { D } from '../../details/common'

type P = { objective: string; sense: string; constraints: string; nonneg: boolean; colorMode: string; cmap: string }
/** a·x + b·y (op) c */
export type Con = { a: number; b: number; c: number; op: '<=' | '>='; text: string }

/** Коэффициенты линейного выражения: значение в (0,0), (1,0), (0,1); проверка линейности в (2,3). */
function linear(expr: string): [number, number, number] {
  const e = compile(expr.replace(/(\d)\s*([xy])/g, '$1*$2'))
  const v = (x: number, y: number) => Number(e.evaluate({ x, y }))
  const c0 = v(0, 0), a = v(1, 0) - c0, b = v(0, 1) - c0
  if (Math.abs(v(2, 3) - (c0 + 2 * a + 3 * b)) > 1e-9 || Math.abs(v(-1.5, 0.7) - (c0 - 1.5 * a + 0.7 * b)) > 1e-9) throw new Error(`«${expr}» — не линейное выражение`)
  return [a, b, c0]
}

export function parseLP(p: P) {
  const [ca, cb, c0] = linear(p.objective)
  const cons: Con[] = []
  for (const raw of p.constraints.split('\n').map((s) => s.trim()).filter(Boolean)) {
    const m = raw.match(/^(.*?)(<=|>=|≤|≥|=<|=>)(.*)$/)
    if (!m) throw new Error(`Не понял ограничение «${raw}» (нужно ≤ или ≥)`)
    const op = m[2] === '<=' || m[2] === '≤' || m[2] === '=<' ? '<=' : '>='
    const [la, lb, l0] = linear(m[1]), [ra, rb, r0] = linear(m[3])
    cons.push({ a: la - ra, b: lb - rb, c: r0 - l0, op, text: raw })
  }
  if (p.nonneg) cons.push({ a: -1, b: 0, c: 0, op: '<=', text: 'x ≥ 0' }, { a: 0, b: -1, c: 0, op: '<=', text: 'y ≥ 0' })
  return { obj: { a: ca, b: cb, c0 }, cons: cons.map((k) => (k.op === '>=' ? { ...k, a: -k.a, b: -k.b, c: -k.c, op: '<=' as const } : k)) }
}

const BIG = 1e4
export function solveLP(obj: { a: number; b: number }, cons: Con[], maximize: boolean) {
  // добавляем «ящик» |x|,|y| ≤ BIG, чтобы обнаружить неограниченность
  const all = [...cons, { a: 1, b: 0, c: BIG }, { a: -1, b: 0, c: BIG }, { a: 0, b: 1, c: BIG }, { a: 0, b: -1, c: BIG }].map((k, i) => ({ ...k, i, box: i >= cons.length }))
  const feas = (x: number, y: number) => all.every((k) => k.a * x + k.b * y <= k.c + 1e-7 * (1 + Math.abs(k.c)))
  const verts: { x: number; y: number; on: number[] }[] = []
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const A = all[i], B = all[j], det = A.a * B.b - A.b * B.a
    if (Math.abs(det) < 1e-12) continue
    const x = (A.c * B.b - A.b * B.c) / det, y = (A.a * B.c - A.c * B.a) / det
    if (!feas(x, y)) continue
    const v = verts.find((q) => Math.hypot(q.x - x, q.y - y) < 1e-7 * (1 + Math.abs(x) + Math.abs(y)))
    if (v) { for (const t of [i, j]) if (!v.on.includes(t)) v.on.push(t) } else verts.push({ x, y, on: [i, j] })
  }
  if (!verts.length) return { status: 'infeasible' as const, poly: [], path: [] }
  const cx = verts.reduce((s, v) => s + v.x, 0) / verts.length, cy = verts.reduce((s, v) => s + v.y, 0) / verts.length
  const poly = verts.sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx))
  const val = (v: { x: number; y: number }) => (maximize ? 1 : -1) * (obj.a * v.x + obj.b * v.y)
  // «Симплекс» на плоскости: идём по соседним вершинам, пока целевая функция растёт
  const n = poly.length
  let cur = poly.findIndex((v) => Math.abs(v.x) < 1e-9 && Math.abs(v.y) < 1e-9)
  if (cur < 0) cur = poly.reduce((best, v, i) => (val(v) < val(poly[best]) ? i : best), 0) // старт с худшей вершины
  const path = [cur]
  for (let guard = 0; guard < n + 2; guard++) {
    const nb = [(cur + 1) % n, (cur + n - 1) % n].filter((i) => val(poly[i]) > val(poly[cur]) + 1e-10)
    if (!nb.length) break
    cur = nb.reduce((b, i) => (val(poly[i]) > val(poly[b]) ? i : b), nb[0])
    path.push(cur)
  }
  const opt = poly[cur]
  const unbounded = opt.on.some((i) => all[i].box)
  const ties = poly.filter((v) => Math.abs(val(v) - val(opt)) < 1e-9).length > 1
  return { status: unbounded ? ('unbounded' as const) : ('optimal' as const), poly, path, opt, ties, all }
}

function View({ params: p }: ViewProps<P>) {
  const parsed = useMemo(() => { try { return { ok: parseLP(p) } } catch (e) { return { err: (e as Error).message } } }, [p])
  const maximize = p.sense === 'max'
  const sol = useMemo(() => (parsed.ok ? solveLP(parsed.ok.obj, parsed.ok.cons, maximize) : null), [parsed, maximize])
  const pb = usePlayback(sol?.path.length ?? 1, { autoplay: true, start: 0 })
  if (!parsed.ok || !sol) return <Note tone="error">{parsed.err}</Note>
  const { obj, cons } = parsed.ok
  if (sol.status === 'infeasible') return <Note tone="warn">Ограничения несовместны: допустимое множество пусто.</Note>
  const step = Math.min(pb.idx, sol.path.length - 1)
  const at = sol.poly[sol.path[step]]
  const fval = (v: { x: number; y: number }) => obj.a * v.x + obj.b * v.y + obj.c0
  // окно: вокруг конечных вершин
  const finite = sol.poly.filter((v) => Math.abs(v.x) < BIG / 2 && Math.abs(v.y) < BIG / 2)
  const xs = [0, ...finite.map((v) => v.x)], ys = [0, ...finite.map((v) => v.y)]
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const pad = Math.max(x1 - x0, y1 - y0, 1) * 0.2; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad
  const colored = p.colorMode === 'map', cm = (CMAPS.some((c) => c.value === p.cmap) ? p.cmap : 'rainbow') as CmapName
  const corners = [fval({ x: x0, y: y0 }), fval({ x: x1, y: y0 }), fval({ x: x0, y: y1 }), fval({ x: x1, y: y1 })], fr = [Math.min(...corners), Math.max(...corners)]
  const binding = sol.opt ? cons.filter((k) => Math.abs(k.a * sol.opt!.x + k.b * sol.opt!.y - k.c) < 1e-7 * (1 + Math.abs(k.c))).map((k) => k.text) : []
  return (
    <>
      <Panel><PlaybackBar pb={pb} n={sol.path.length} label={`шаг симплекса ${step} из ${sol.path.length - 1}`} /></Panel>
      <StatsCard items={[
        { label: maximize ? 'Максимум' : 'Минимум', value: sol.status === 'unbounded' ? '∞ (не ограничена)' : fmt(fval(sol.opt!), 6), tone: sol.status === 'unbounded' ? 'bad' : 'accent' },
        { label: 'Оптимальная точка', value: sol.status === 'unbounded' ? '—' : `x = ${fmt(sol.opt!.x, 5)}, y = ${fmt(sol.opt!.y, 5)}`, hint: sol.ties ? 'оптимум на целом ребре — решений бесконечно много' : undefined },
        { label: 'Вершин многоугольника', value: String(sol.poly.filter((v) => !v.on.some((i) => sol.all![i].box)).length) },
        { label: 'Активные ограничения', value: binding.length ? binding.join(';  ') : '—', hint: 'выполняются как равенства' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title="Допустимая область и линии уровня целевой функции">
          <CanvasPlot view={{ x0, x1, y0, y1 }} height={440} square deps={[sol, step]} xLabel="x" yLabel="y"
            onPointer={(x, y) => [`(${fmt(x, 3)}, ${fmt(y, 3)})`, `цель = ${fmt(obj.a * x + obj.b * y + obj.c0, 4)}`, cons.every((k) => k.a * x + k.b * y <= k.c + 1e-9) ? 'допустимо' : 'вне области']}
            draw={(ctx, sc, pal) => {
              if (colored) { // заливка плоскости цветом по значению целевой функции; вне допустимой области — бледнее
                const N = 90, inside = (x: number, y: number) => cons.every((k) => k.a * x + k.b * y <= k.c + 1e-9)
                for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
                  const x = x0 + ((i + 0.5) / N) * (x1 - x0), y = y0 + ((j + 0.5) / N) * (y1 - y0)
                  ctx.globalAlpha = inside(x, y) ? 0.9 : 0.28; ctx.fillStyle = cmapCss(cm, (fval({ x, y }) - fr[0]) / (fr[1] - fr[0] || 1))
                  const X0 = sc.sx(x0 + (i / N) * (x1 - x0)), X1 = sc.sx(x0 + ((i + 1) / N) * (x1 - x0)), Y0 = sc.sy(y0 + (j / N) * (y1 - y0)), Y1 = sc.sy(y0 + ((j + 1) / N) * (y1 - y0))
                  ctx.fillRect(Math.min(X0, X1), Math.min(Y0, Y1), Math.abs(X1 - X0) + 0.6, Math.abs(Y1 - Y0) + 0.6)
                }
                ctx.globalAlpha = 1
              }
              // ограничения
              cons.forEach((k, i) => {
                ctx.strokeStyle = pal.s[(i + 2) % 8]; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.8; ctx.beginPath()
                if (Math.abs(k.b) > 1e-12) { ctx.moveTo(sc.sx(x0), sc.sy((k.c - k.a * x0) / k.b)); ctx.lineTo(sc.sx(x1), sc.sy((k.c - k.a * x1) / k.b)) }
                else { ctx.moveTo(sc.sx(k.c / k.a), sc.sy(y0)); ctx.lineTo(sc.sx(k.c / k.a), sc.sy(y1)) }
                ctx.stroke()
              })
              ctx.globalAlpha = 1
              // область
              ctx.fillStyle = pal.s[0]; ctx.globalAlpha = colored ? 0 : 0.16; ctx.beginPath()
              sol.poly.forEach((v, i) => (i ? ctx.lineTo(sc.sx(v.x), sc.sy(v.y)) : ctx.moveTo(sc.sx(v.x), sc.sy(v.y)))); ctx.closePath(); ctx.fill()
              ctx.globalAlpha = 1; ctx.strokeStyle = pal.s[0]; ctx.lineWidth = 2; ctx.stroke()
              // линия уровня через текущую вершину + направление роста
              const lvl = obj.a * at.x + obj.b * at.y
              ctx.setLineDash([6, 4]); ctx.strokeStyle = pal.fg2; ctx.lineWidth = 1.5; ctx.beginPath()
              if (Math.abs(obj.b) > 1e-12) { ctx.moveTo(sc.sx(x0), sc.sy((lvl - obj.a * x0) / obj.b)); ctx.lineTo(sc.sx(x1), sc.sy((lvl - obj.a * x1) / obj.b)) }
              else if (Math.abs(obj.a) > 1e-12) { ctx.moveTo(sc.sx(lvl / obj.a), sc.sy(y0)); ctx.lineTo(sc.sx(lvl / obj.a), sc.sy(y1)) }
              ctx.stroke(); ctx.setLineDash([])
              const gn = Math.hypot(obj.a, obj.b) || 1, L = (x1 - x0) * 0.1 * (maximize ? 1 : -1)
              const ax = at.x + (obj.a / gn) * L, ay = at.y + (obj.b / gn) * L
              ctx.strokeStyle = pal.fg; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sc.sx(at.x), sc.sy(at.y)); ctx.lineTo(sc.sx(ax), sc.sy(ay)); ctx.stroke()
              const ang = Math.atan2(sc.sy(ay) - sc.sy(at.y), sc.sx(ax) - sc.sx(at.x))
              ctx.fillStyle = pal.fg; ctx.beginPath(); ctx.moveTo(sc.sx(ax), sc.sy(ay)); ctx.lineTo(sc.sx(ax) - 9 * Math.cos(ang - 0.4), sc.sy(ay) - 9 * Math.sin(ang - 0.4)); ctx.lineTo(sc.sx(ax) - 9 * Math.cos(ang + 0.4), sc.sy(ay) - 9 * Math.sin(ang + 0.4)); ctx.fill()
              // путь симплекса
              ctx.strokeStyle = pal.s[1]; ctx.lineWidth = 3; ctx.beginPath()
              sol.path.slice(0, step + 1).forEach((vi, i) => { const v = sol.poly[vi]; i ? ctx.lineTo(sc.sx(v.x), sc.sy(v.y)) : ctx.moveTo(sc.sx(v.x), sc.sy(v.y)) }); ctx.stroke()
              for (const v of sol.poly) { ctx.fillStyle = pal.surface; ctx.strokeStyle = pal.s[0]; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sc.sx(v.x), sc.sy(v.y), 4, 0, 7); ctx.fill(); ctx.stroke() }
              ctx.fillStyle = pal.s[1]; ctx.beginPath(); ctx.arc(sc.sx(at.x), sc.sy(at.y), 7, 0, 7); ctx.fill()
            }} />
          {colored && <div className="mt-2"><Colorbar name={cm} label="цель" value={(t) => fr[0] + t * (fr[1] - fr[0])} fmt={(v) => fmt(v, 3)} /></div>}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-fg-2">
            {cons.map((k, i) => <span key={i} className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ background: `var(--s${((i + 2) % 8) + 1})` }} />{k.text}</span>)}
            <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-fg-2" />линия уровня цели</span>
          </div>
        </Panel>
        <Panel title="Шаги симплекс-метода" actions={<CsvButton rows={() => sol.poly.map((v) => ({ x: v.x, y: v.y, objective: fval(v) }))} label="CSV вершин" />}>
          <Steps steps={[
            { title: 'Стартовая вершина', text: Math.abs(sol.poly[sol.path[0]].x) < 1e-9 && Math.abs(sol.poly[sol.path[0]].y) < 1e-9 ? 'Начало координат допустимо — с него стартует симплекс (все переменные небазисные).' : 'Начало координат недопустимо — стартуем с худшей вершины (в настоящем симплексе её находит «фаза 1»).' },
            ...sol.path.map((vi, i) => {
              const v = sol.poly[vi]
              return { title: i === 0 ? `Вершина (${fmt(v.x, 4)}, ${fmt(v.y, 4)})` : `Переход по ребру → (${fmt(v.x, 4)}, ${fmt(v.y, 4)})`, text: `Значение цели: **${fmt(fval(v), 6)}**${i === sol.path.length - 1 ? '. Соседние вершины не лучше — это оптимум (по выпуклости локальный оптимум глобален).' : ''}` }
            }),
            ...(sol.status === 'unbounded' ? [{ title: 'Вывод', text: 'Целевая функция растёт неограниченно вдоль допустимого луча — задача не имеет конечного решения.' }] : []),
          ]} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'linear-programming',
  name: 'Линейное программирование',
  category: 'optimization',
  type: 'analytic',
  View,
  order: 3,
  summary: 'Задача ЛП с двумя переменными: допустимый многоугольник, линии уровня и путь симплекс-метода по вершинам.',
  paramsSchema: [
    { key: 'objective', label: 'Целевая функция', kind: 'text', default: '3x + 5y' },
    { key: 'sense', label: 'Направление', kind: 'select', default: 'max', options: [{ value: 'max', label: 'максимизировать' }, { value: 'min', label: 'минимизировать' }] },
    { key: 'constraints', label: 'Ограничения (по одному в строке)', kind: 'text', multiline: true, default: 'x <= 4\n2y <= 12\n3x + 2y <= 18', hint: 'Знаки <= или >=, например «x + y >= 2»' },
    { key: 'nonneg', label: 'x ≥ 0, y ≥ 0', kind: 'boolean', default: true },
    { key: 'colorMode', label: 'Раскраска', kind: 'select', default: 'classic', options: [{ value: 'classic', label: 'Как было' }, { value: 'map', label: 'Цветная заливка по целевой функции' }],
      details: D('Прежний вид или заливка плоскости цветом по значению целевой функции: синий — минимум в окне, красный — максимум. Вне допустимой области цвет бледнее.', 'Не число.', 'Не число.', 'В заливке хорошо видно, что линии уровня — параллельные прямые, и оптимум лежит в самой «горячей» (или холодной) вершине.', 'Как карта цен участков: ищем самый дорогой участок внутри забора.', 'f(x, y) = c_1x + c_2y,\\ \\text{цвет} = \\mathrm{cmap}\\big(t(\\hl{f})\\big)') },
    { key: 'cmap', label: 'Цветовая карта', kind: 'select', default: 'rainbow', options: CMAPS, showIf: (q) => q.colorMode === 'map',
      details: D('Палитра заливки. Rainbow: синий (минимум) → зелёный → жёлтый → красный (максимум).', 'Не число.', 'Не число.', 'Viridis/Plasma — для дальтоников и печати; Coolwarm — расходящаяся палитра.', 'Как переключить стиль карты погоды.', '\\text{цвет} = \\hl{\\mathrm{cmap}}(t)') },
  ],
  presets: [
    { name: 'Заводы Wyndor', params: { objective: '3x + 5y', sense: 'max', constraints: 'x <= 4\n2y <= 12\n3x + 2y <= 18', nonneg: true }, note: 'Классика из учебника Хиллера: оптимум (2, 6), прибыль 36' },
    { name: 'Диета (минимум)', params: { objective: '2x + 3y', sense: 'min', constraints: 'x + 2y >= 8\n3x + y >= 9\nx + y <= 10', nonneg: true }, note: 'Минимальная стоимость при нормах питательных веществ' },
    { name: 'Неограниченная', params: { objective: 'x + y', sense: 'max', constraints: '-x + y <= 2\nx - 2y <= 4', nonneg: true }, note: 'Область уходит в бесконечность' },
  ],
  explanation: {
    what: 'Линейное программирование — максимизация (минимизация) линейной функции при линейных ограничениях-неравенствах. Каждое ограничение отсекает полуплоскость, их пересечение — выпуклый многоугольник. Линии уровня цели — параллельные прямые; оптимум достигается в **вершине** многоугольника, где последняя линия уровня его касается.\n\nСимплекс-метод не перебирает все вершины, а идёт от вершины к соседней по ребру, каждый раз улучшая цель.',
    formulas: [
      { tex: '\\max\; c_1x + c_2y\\quad\\text{при}\\quad a_{i1}x + a_{i2}y \\le b_i,\; x,y\\ge0' },
      { tex: '\\text{оптимум} \\in \\{\\text{вершины допустимого многоугольника}\\}', caption: 'Основная теорема ЛП' },
    ],
    watch: 'Пунктир — линия уровня цели через текущую вершину, стрелка — направление улучшения. Когда линия уровня больше не может сдвинуться по стрелке, не покидая область, — оптимум найден. Активные ограничения в оптимуме — это «узкие места» (в экономике у них ненулевые теневые цены).',
    applications: 'Планирование производства, логистика и транспортная задача, составление рационов и смесей, распределение бюджета рекламы, расписания, сетевые потоки; ЛП — основа целочисленного программирования.',
  },
  preview(ctx, w, h, color, fg) {
    const pts = [[0.1, 0.9], [0.1, 0.25], [0.45, 0.12], [0.85, 0.45], [0.85, 0.9]]
    ctx.fillStyle = color; ctx.globalAlpha = 0.2; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h))); ctx.closePath(); ctx.fill()
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke()
    ctx.setLineDash([4, 3]); ctx.strokeStyle = fg; ctx.beginPath(); ctx.moveTo(0.2 * w, 0); ctx.lineTo(0.95 * w, 0.75 * h); ctx.stroke(); ctx.setLineDash([])
  },
})
