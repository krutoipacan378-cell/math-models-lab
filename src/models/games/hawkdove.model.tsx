import { FONT } from '../../lib/font'
import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { rk4 } from '../../lib/ode'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { CanvasPlot } from '../../components/CanvasCharts'
import { Tex } from '../../components/Formula'
import { fmt, pct } from '../../lib/format'

type P = { V: number; C: number; bourgeois: boolean; h0: number; d0: number; T: number }

export function payoffMatrix(V: number, C: number, withB: boolean) {
  const M = [
    [(V - C) / 2, V, (3 * V - C) / 4],
    [0, V / 2, V / 4],
    [(V - C) / 4, (3 * V) / 4, V / 2],
  ]
  return withB ? M : M.slice(0, 2).map((r) => r.slice(0, 2))
}

export function replicator(p: P) {
  const M = payoffMatrix(p.V, p.C, p.bourgeois)
  const k = M.length
  let x0 = p.bourgeois ? [p.h0, p.d0, Math.max(0, 1 - p.h0 - p.d0)] : [p.h0, 1 - p.h0]
  const s = x0.reduce((a, b) => a + b, 0); x0 = x0.map((v) => v / s)
  const f = (_t: number, x: number[]) => {
    const fit = M.map((row) => row.reduce((acc, m, j) => acc + m * x[j], 0))
    const avg = fit.reduce((acc, fi, i) => acc + fi * x[i], 0)
    return x.map((xi, i) => xi * (fit[i] - avg))
  }
  const sol = rk4(f, x0, 0, p.T, p.T / 800, (y) => { const c = y.map((v) => Math.max(0, v)); const t = c.reduce((a, b) => a + b, 0); return c.map((v) => v / t) })
  return { M, k, rows: sol.t.map((t, i) => ({ t, H: sol.y[i][0], D: sol.y[i][1], B: k === 3 ? sol.y[i][2] : undefined, avg: (() => { const x = sol.y[i]; return M.reduce((acc, row, a) => acc + x[a] * row.reduce((q, m, b) => q + m * x[b], 0), 0) })() })) }
}

function View({ params: p, setParams }: ViewProps<P>) {
  const res = useMemo(() => replicator(p), [p])
  const pb = usePlayback(res.rows.length, { autoplay: true })
  const cur = res.rows[Math.min(pb.idx, res.rows.length - 1)]
  const ess = p.V >= p.C ? 1 : p.V / p.C
  const names = ['Ястреб', 'Голубь', 'Буржуа']
  // симплекс для 3 стратегий
  const tri = (x: number[]) => [x[1] + x[2] / 2, (x[2] * Math.sqrt(3)) / 2] as const
  return (
    <>
      <Panel><PlaybackBar pb={pb} n={res.rows.length} label={`t = ${cur.t.toFixed(1)}`} /></Panel>
      <StatsCard items={[
        { label: 'Доля ястребов', value: pct(cur.H, 1), tone: 'accent' },
        { label: 'Доля голубей', value: pct(cur.D, 1) },
        ...(p.bourgeois ? [{ label: 'Доля буржуа', value: pct(cur.B ?? 0, 1) }] : []),
        { label: 'ESS (только H и D)', value: p.V >= p.C ? 'все ястребы' : `x* = V/C = ${fmt(ess, 3)}` },
        { label: 'Средний выигрыш', value: fmt(cur.avg, 3), hint: `если бы все были голубями: ${fmt(p.V / 2, 3)}` },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Доли стратегий во времени" actions={<CsvButton rows={() => res.rows} />}>
          <LineChartBox data={res.rows} x="t" height={300} xLabel="время" yDomain={[0, 1]}
            series={[{ key: 'H', name: 'ястребы', color: 'var(--s8)' }, { key: 'D', name: 'голуби', color: 'var(--s1)' }, ...(p.bourgeois ? [{ key: 'B', name: 'буржуа', color: 'var(--s4)' }] : [])]}
            refY={!p.bourgeois && p.V < p.C ? [{ v: ess, label: 'ESS V/C' }] : []} refX={[{ v: cur.t, color: 'var(--fg-3)' }]} />
        </Panel>
        <Panel title={p.bourgeois ? 'Траектория в симплексе (клик — новый старт)' : 'Платёжная матрица'}>
          {p.bourgeois ? (
            <CanvasPlot view={{ x0: -0.08, x1: 1.08, y0: -0.08, y1: 0.95 }} height={300} deps={[res, pb.idx]} cursor="crosshair"
              onClick={(X, Y) => { const B = Y / (Math.sqrt(3) / 2), D = X - B / 2, H = 1 - D - B; if (H >= 0 && D >= 0 && B >= 0) setParams({ h0: +H.toFixed(3), d0: +D.toFixed(3) }) }}
              draw={(ctx, sc, pal) => {
                const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(tri)
                ctx.strokeStyle = pal.fg3; ctx.lineWidth = 1.5; ctx.beginPath(); V.forEach(([x, y], i) => (i ? ctx.lineTo(sc.sx(x), sc.sy(y)) : ctx.moveTo(sc.sx(x), sc.sy(y)))); ctx.closePath(); ctx.stroke()
                ctx.fillStyle = pal.fg2; ctx.font = '13px ' + FONT; ctx.textAlign = 'center'
                names.forEach((n, i) => ctx.fillText(n, sc.sx(V[i][0]), sc.sy(V[i][1]) + (i === 2 ? -8 : 16)))
                ctx.strokeStyle = pal.s[0]; ctx.lineWidth = 2; ctx.beginPath()
                res.rows.slice(0, pb.idx + 1).forEach((r, i) => { const [x, y] = tri([r.H, r.D, r.B ?? 0]); i ? ctx.lineTo(sc.sx(x), sc.sy(y)) : ctx.moveTo(sc.sx(x), sc.sy(y)) })
                ctx.stroke()
                const [cx, cy] = tri([cur.H, cur.D, cur.B ?? 0])
                ctx.fillStyle = pal.s[1]; ctx.beginPath(); ctx.arc(sc.sx(cx), sc.sy(cy), 5, 0, 7); ctx.fill()
              }} />
          ) : null}
          <div className="mt-2 overflow-x-auto">
            <Tex display tex={`\\begin{array}{c|${'c'.repeat(res.k)}} & ${names.slice(0, res.k).join(' & ')} \\\\ \\hline ${res.M.map((r, i) => names[i] + ' & ' + r.map((v) => +v.toFixed(2)).join(' & ')).join(' \\\\ ')}\\end{array}`} />
          </div>
          <div className="text-[13px] text-fg-3">Выигрыш стратегии строки при встрече со стратегией столбца.</div>
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'hawk-dove',
  name: 'Ястребы и голуби',
  category: 'games',
  type: 'dynamic',
  View,
  order: 3,
  summary: 'Эволюционная теория игр: агрессивные и мирные стратегии борются за ресурс. Репликаторная динамика приводит к смешанному равновесию V/C.',
  paramsSchema: [
    { key: 'V', label: 'V — ценность ресурса', kind: 'number', min: 0.1, max: 10, step: 0.1, default: 2 },
    { key: 'C', label: 'C — цена драки', kind: 'number', min: 0.1, max: 20, step: 0.1, default: 6 },
    { key: 'bourgeois', label: 'Добавить стратегию «Буржуа»', kind: 'boolean', default: false, hint: 'Ястреб на своей территории, голубь на чужой' },
    { key: 'h0', label: 'Начальная доля ястребов', kind: 'number', min: 0.01, max: 0.99, step: 0.01, default: 0.05 },
    { key: 'd0', label: 'Начальная доля голубей', kind: 'number', min: 0.01, max: 0.99, step: 0.01, default: 0.9, showIf: (p) => p.bourgeois === true },
    { key: 'T', label: 'Время T', kind: 'number', min: 5, max: 200, step: 5, default: 40 },
  ],
  presets: [
    { name: 'Устойчивость (V < C)', params: { V: 2, C: 6, bourgeois: false, h0: 0.05, T: 40 }, note: 'Сходимость к доле ястребов V/C = 1/3' },
    { name: 'Дешёвые драки (V > C)', params: { V: 6, C: 2, bourgeois: false, h0: 0.05, T: 30 }, note: 'Ястребы вытесняют голубей полностью' },
    { name: 'Буржуа побеждает', params: { V: 2, C: 6, bourgeois: true, h0: 0.3, d0: 0.6, T: 120 }, note: 'Условная стратегия «уважай собственность» — ESS' },
  ],
  explanation: {
    what: 'Животные одного вида спорят за ресурс ценности $V$. Ястреб всегда дерётся, голубь отступает при угрозе. Два ястреба дерутся, и проигравший платит $C$. Если $C > V$, драки слишком дороги: в популяции из одних ястребов выгодно быть голубем, а среди голубей — ястребом. Итог — смешанное эволюционно стабильное состояние с долей ястребов $V/C$.\n\nРепликаторная динамика: стратегии, приносящие больше среднего, размножаются быстрее. «Буржуа» использует асимметрию (кто владелец) — и вытесняет обе исходные стратегии.',
    formulas: [
      { tex: 'A = \\begin{pmatrix} \\frac{V-C}{2} & V \\\\ 0 & \\frac V2 \\end{pmatrix}' },
      { tex: '\\dot x_i = x_i\\big((Ax)_i - x^\\top A x\\big)', caption: 'Репликаторное уравнение' },
      { tex: 'x_H^* = \\frac VC\\quad (V < C)', caption: 'Эволюционно стабильная стратегия' },
    ],
    watch: 'Доля ястребов выходит на $V/C$ из любого внутреннего старта — сравните со смешанным равновесием Нэша той же матрицы в «Решателе игр». Средний выигрыш популяции при ESS ниже, чем у популяции одних голубей: эволюция не максимизирует общее благо. С «Буржуа» траектория в симплексе уходит в угол B.',
    applications: 'Поведенческая экология (ритуальные бои, территориальность), эволюция агрессии, конкуренция фирм (ценовые войны vs уступчивость), международные конфликты (игра «цыплёнок»), эволюционные алгоритмы.',
  },
  preview(ctx, w, h, color, fg) {
    const r = replicator({ V: 2, C: 6, bourgeois: false, h0: 0.03, d0: 0.5, T: 40 })
    for (const [k, c] of [['H', color], ['D', fg]] as const) { ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.beginPath(); r.rows.forEach((q, i) => { const X = (q.t / 40) * w, Y = h - 4 - (q as any)[k] * (h - 8); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }); ctx.stroke() }
  },
})
