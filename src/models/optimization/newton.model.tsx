import { FONT } from '../../lib/font'
import { useMemo } from 'react'
import { derivative, parse } from 'mathjs'
import { defineModel, type ViewProps } from '../types'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { CanvasPlot } from '../../components/CanvasCharts'
import { LineChartBox } from '../../components/charts'
import { Tex } from '../../components/Formula'
import { fmt } from '../../lib/format'

type P = { expr: string; x0: number; steps: number; xmin: number; xmax: number }
type Iter = { k: number; x: number; fx: number; dfx: number; next: number; err: number; order: number | null }

export function newton(f: (x: number) => number, df: (x: number) => number, x0: number, steps: number) {
  const it: Iter[] = []
  let x = x0
  for (let k = 0; k < steps; k++) {
    const fx = f(x), dfx = df(x)
    if (!Number.isFinite(fx) || !Number.isFinite(dfx) || dfx === 0) { it.push({ k, x, fx, dfx, next: NaN, err: NaN, order: null }); break }
    const next = x - fx / dfx
    it.push({ k, x, fx, dfx, next, err: Math.abs(next - x), order: null })
    if (!Number.isFinite(next) || Math.abs(next) > 1e12) break
    x = next
    if (Math.abs(fx) < 1e-15) break
  }
  // порядок сходимости: p ≈ ln(e_{k+1}/e_k) / ln(e_k/e_{k-1})
  for (let k = 2; k < it.length; k++) {
    const e0 = it[k - 2].err, e1 = it[k - 1].err, e2 = it[k].err
    if (e0 > 0 && e1 > 0 && e2 > 0 && e1 < 0.5 && e2 > 1e-14) it[k].order = Math.log(e2 / e1) / Math.log(e1 / e0)
  }
  return it
}

export function bisectionSteps(f: (x: number) => number, a: number, b: number, tol = 1e-12) {
  let fa = f(a); if (fa * f(b) > 0) return null
  let k = 0
  while (b - a > tol && k < 200) { const m = (a + b) / 2, fm = f(m); if (fa * fm <= 0) b = m; else { a = m; fa = fm }; k++ }
  return { k, root: (a + b) / 2 }
}

function compile(expr: string) {
  try {
    const node = parse(expr)
    const d = derivative(node, 'x')
    const fc = node.compile(), dc = d.compile()
    const f = (x: number) => Number(fc.evaluate({ x })), df = (x: number) => Number(dc.evaluate({ x }))
    f(0.3); df(0.3)
    return { f, df, tex: node.toTex(), dtex: d.toTex() }
  } catch (e) { return { error: (e as Error).message } }
}

function View({ params: p, setParams }: ViewProps<P>) {
  const c = useMemo(() => compile(p.expr), [p.expr])
  const its = useMemo(() => ('f' in c && c.f ? newton(c.f, c.df!, p.x0, p.steps) : []), [c, p.x0, p.steps])
  const pb = usePlayback(its.length * 2 + 1, { autoplay: true, start: 0 })
  const curve = useMemo(() => {
    if (!('f' in c) || !c.f) return { pts: [] as [number, number][], y0: -1, y1: 1 }
    const pts: [number, number][] = []
    for (let i = 0; i <= 600; i++) { const x = p.xmin + ((p.xmax - p.xmin) * i) / 600; pts.push([x, c.f(x)]) }
    const ys = pts.map((q) => q[1]).filter(Number.isFinite).sort((a, b) => a - b)
    let lo = ys[Math.floor(ys.length * 0.02)], hi = ys[Math.floor(ys.length * 0.98)]
    lo = Math.min(lo, 0); hi = Math.max(hi, 0); const pad = (hi - lo) * 0.12 || 1
    return { pts, y0: lo - pad, y1: hi + pad }
  }, [c, p.xmin, p.xmax])
  if (!('f' in c) || !c.f) return <Note tone="error">Ошибка в формуле: {(c as any).error}</Note>
  const shown = Math.floor(pb.idx / 2) // сколько итераций полностью показано
  const phase = pb.idx % 2 // 1 — показываем касательную очередного шага
  const last = its[its.length - 1]
  const root = last ? (Number.isFinite(last.next) ? last.next : last.x) : NaN
  const ok = last && Math.abs(c.f(root)) < 1e-9
  const bis = bisectionSteps(c.f, p.xmin, p.xmax)
  const errRows = its.filter((r) => r.err > 0).map((r) => ({ k: r.k + 1, err: r.err }))
  return (
    <>
      <Panel><PlaybackBar pb={pb} n={its.length * 2 + 1} label={`итерация ${Math.min(shown + phase, its.length)} из ${its.length}`} /></Panel>
      <StatsCard items={[
        { label: 'Найденный корень', value: ok ? fmt(root, 12) : 'не сошлось', tone: ok ? 'accent' : 'bad', hint: ok ? `f(x) = ${fmt(c.f(root), 2)}` : 'попробуйте другой x₀' },
        { label: 'Итераций Ньютона', value: String(its.length), hint: 'до |f| < 1e−15 или лимита' },
        { label: 'Бисекция на [xmin, xmax]', value: bis ? `${bis.k} шагов` : 'нет смены знака', hint: bis ? `до точности 1e−12 → ${fmt(bis.root, 10)}` : undefined },
        { label: 'Порядок сходимости', value: (() => { const o = its.map((r) => r.order).filter((v): v is number => v !== null); return o.length ? fmt(o[o.length - 1], 3) : '—' })(), hint: 'теория: 2 для простого корня' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Касательные Ньютона (клик — новый x₀)">
          <div className="mb-2 text-[13px] text-fg-2"><Tex tex={`f(x) = ${c.tex},\\qquad f'(x) = ${c.dtex}`} /></div>
          <CanvasPlot view={{ x0: p.xmin, x1: p.xmax, y0: curve.y0, y1: curve.y1 }} height={380} deps={[curve, its, pb.idx]} xLabel="x" yLabel="f(x)" cursor="crosshair"
            onClick={(x) => setParams({ x0: +x.toFixed(3) })}
            draw={(ctx, sc, pal) => {
              ctx.strokeStyle = pal.fg3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(sc.sx(p.xmin), sc.sy(0)); ctx.lineTo(sc.sx(p.xmax), sc.sy(0)); ctx.stroke()
              ctx.strokeStyle = pal.s[0]; ctx.lineWidth = 2; ctx.beginPath()
              let pen = false
              for (const [x, y] of curve.pts) { if (!Number.isFinite(y) || y < curve.y0 - 1e3 * (curve.y1 - curve.y0) || y > curve.y1 + 1e3 * (curve.y1 - curve.y0)) { pen = false; continue } pen ? ctx.lineTo(sc.sx(x), sc.sy(y)) : ctx.moveTo(sc.sx(x), sc.sy(y)); pen = true }
              ctx.stroke()
              const upto = Math.min(shown + phase, its.length)
              for (let i = 0; i < upto; i++) {
                const r = its[i]; if (!Number.isFinite(r.next)) continue
                const current = i === upto - 1
                ctx.globalAlpha = current ? 1 : 0.35
                // касательная через (x, f(x)) до пересечения с осью
                ctx.strokeStyle = pal.s[1]; ctx.lineWidth = current ? 2 : 1
                const span = (p.xmax - p.xmin) * 0.08, a = Math.min(r.x, r.next) - span, b = Math.max(r.x, r.next) + span
                ctx.beginPath(); ctx.moveTo(sc.sx(a), sc.sy(r.fx + r.dfx * (a - r.x))); ctx.lineTo(sc.sx(b), sc.sy(r.fx + r.dfx * (b - r.x))); ctx.stroke()
                ctx.setLineDash([3, 3]); ctx.strokeStyle = pal.fg3; ctx.lineWidth = 1
                ctx.beginPath(); ctx.moveTo(sc.sx(r.x), sc.sy(0)); ctx.lineTo(sc.sx(r.x), sc.sy(r.fx)); ctx.stroke(); ctx.setLineDash([])
                ctx.fillStyle = pal.s[0]; ctx.beginPath(); ctx.arc(sc.sx(r.x), sc.sy(r.fx), 4, 0, 7); ctx.fill()
                ctx.fillStyle = pal.s[1]; ctx.beginPath(); ctx.arc(sc.sx(r.next), sc.sy(0), 4, 0, 7); ctx.fill()
                if (current) { ctx.fillStyle = pal.fg; ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(`x${i + 1}`, sc.sx(r.next), sc.sy(0) + 16) }
              }
              ctx.globalAlpha = 1
              ctx.fillStyle = pal.fg; ctx.beginPath(); ctx.arc(sc.sx(p.x0), sc.sy(0), 4, 0, 7); ctx.fill()
            }} />
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title="Итерации" bodyClass="p-0" actions={<CsvButton rows={() => its.map((r) => ({ k: r.k, x: r.x, f: r.fx, df: r.dfx, x_next: r.next, step: r.err }))} />}>
            <div className="max-h-[260px] overflow-y-auto">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-surface text-left text-[13px] uppercase tracking-wide text-fg-3"><tr><th className="px-3 py-1.5 font-medium">k</th><th className="px-2 font-medium">x_k</th><th className="px-2 font-medium">f(x_k)</th><th className="px-3 text-right font-medium">|x_{'{k+1}'} − x_k|</th></tr></thead>
                <tbody>{its.map((r, i) => (
                  <tr key={i} className={'border-t border-line ' + (i < shown + phase ? '' : 'opacity-35')}>
                    <td className="num px-3 py-1">{r.k}</td><td className="num px-2">{fmt(r.x, 12)}</td><td className="num px-2">{fmt(r.fx, 3)}</td><td className="num px-3 text-right">{fmt(r.err, 3)}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Размер шага (лог. шкала)">
            <LineChartBox data={errRows} x="k" height={180} logY xLabel="итерация" series={[{ key: 'err', name: '|Δx|', color: 'var(--s1)', dot: true }]} legend={false} />
          </Panel>
        </div>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'newton-root',
  name: 'Метод Ньютона',
  category: 'optimization',
  type: 'analytic',
  View,
  order: 2,
  summary: 'Поиск корня уравнения f(x) = 0 касательными: пошаговая анимация, квадратичная сходимость, циклы и расходимость.',
  paramsSchema: [
    { key: 'expr', label: 'f(x) =', kind: 'text', default: 'x^2 - 2', hint: 'Производная считается символьно (mathjs)' },
    { key: 'x0', label: 'Начальное приближение x₀', kind: 'number', min: -10, max: 10, step: 0.01, default: 3 },
    { key: 'steps', label: 'Максимум итераций', kind: 'number', min: 1, max: 50, step: 1, default: 8 },
    { key: 'xmin', label: 'Окно: x от', kind: 'number', min: -20, max: 0, step: 0.5, default: -1 },
    { key: 'xmax', label: 'Окно: x до', kind: 'number', min: 0.5, max: 20, step: 0.5, default: 4 },
  ],
  presets: [
    { name: '√2', params: { expr: 'x^2 - 2', x0: 3, steps: 8, xmin: -1, xmax: 4 }, note: 'Число верных знаков удваивается на каждом шаге' },
    { name: 'cos x = x', params: { expr: 'cos(x) - x', x0: -0.5, steps: 8, xmin: -2, xmax: 2 }, note: 'Корень 0.739085… (число Дотти)' },
    { name: 'Зацикливание', params: { expr: 'x^3 - 2x + 2', x0: 0, steps: 12, xmin: -2.5, xmax: 2 }, note: 'x₀ = 0 → 1 → 0 → 1 … метод не сходится' },
    { name: 'Расходимость', params: { expr: 'atan(x)', x0: 1.5, steps: 6, xmin: -15, xmax: 15 }, note: 'Слишком далёкий старт — шаги растут' },
  ],
  explanation: {
    what: 'Метод Ньютона заменяет функцию её касательной в текущей точке и берёт точку пересечения касательной с осью $x$ как следующее приближение. Вблизи простого корня ошибка возводится в квадрат на каждом шаге — это **квадратичная сходимость**: 1 → 2 → 4 → 8 → 16 верных знаков. Но метод локальный: из плохой стартовой точки он может зациклиться или улететь.',
    formulas: [
      { tex: 'x_{k+1} = x_k - \\frac{f(x_k)}{f\'(x_k)}' },
      { tex: 'e_{k+1} \\approx \\frac{f\'\'(x^*)}{2f\'(x^*)}\\,e_k^2', caption: 'Квадратичная сходимость' },
      { tex: 'p \\approx \\frac{\\ln(e_{k+1}/e_k)}{\\ln(e_k/e_{k-1})}', caption: 'Оценка порядка сходимости по итерациям' },
    ],
    watch: 'Для $\\sqrt2$ столбец $x_k$ быстро стабилизируется, а график шага на лог-шкале падает всё круче (парабола вниз). Сравните с бисекцией: ей нужно ~40 шагов до той же точности. В пресетах «Зацикливание» и «Расходимость» видно, где Ньютон ломается. Кликните по графику, чтобы выбрать $x_0$.',
    applications: 'Вычисление квадратных корней и обратных чисел в процессорах, решение нелинейных уравнений в инженерии, подбор implied volatility в финансах, метод Ньютона–Рафсона в оптимизации (с гессианом), расчёт режимов электросетей.',
  },
  preview(ctx, w, h, color, fg) {
    const X = (x: number) => ((x + 0.5) / 3.5) * w, Y = (y: number) => h - ((y + 2.5) / 9) * h
    ctx.strokeStyle = fg; ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(w, Y(0)); ctx.stroke(); ctx.globalAlpha = 1
    ctx.strokeStyle = fg; ctx.lineWidth = 2; ctx.beginPath(); for (let i = 0; i <= 50; i++) { const x = -0.5 + (3.5 * i) / 50; i ? ctx.lineTo(X(x), Y(x * x - 2)) : ctx.moveTo(X(x), Y(x * x - 2)) } ctx.stroke()
    ctx.strokeStyle = color; let x = 2.8
    for (let k = 0; k < 3; k++) { const nx = x - (x * x - 2) / (2 * x); ctx.beginPath(); ctx.moveTo(X(x), Y(x * x - 2)); ctx.lineTo(X(nx), Y(0)); ctx.stroke(); x = nx }
  },
})
