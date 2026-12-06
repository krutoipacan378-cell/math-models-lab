import { useMemo, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { Button, CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { StateGraph } from '../../components/StateGraph'
import { Steps, type Step } from '../../components/Formula'
import { solve } from '../../lib/linalg'
import { fmt } from '../../lib/format'

type P = { graph: string; d: number; tol: number }
const L = 'ABCDEFGHIJ'

export function parseGraph(text: string) {
  const [head, ...rest] = text.trim().split(/\n+/)
  const n = Math.max(2, Math.min(10, parseInt(head) || 2))
  const edges = new Set<string>()
  for (const tok of rest.join(' ').split(/\s+/)) { const m = tok.match(/^(\d+)>(\d+)$/); if (m && +m[1] < n && +m[2] < n && m[1] !== m[2]) edges.add(`${m[1]}>${m[2]}`) }
  return { n, edges: [...edges].map((e) => e.split('>').map(Number) as [number, number]) }
}
const serialize = (n: number, edges: [number, number][]) => `${n}\n${edges.map(([a, b]) => `${a}>${b}`).join(' ')}`

export function pagerank(n: number, edges: [number, number][], d: number, tol = 1e-10, maxIt = 500) {
  const out = new Array(n).fill(0)
  edges.forEach(([a]) => out[a]++)
  let r = new Array(n).fill(1 / n)
  const hist = [r.slice()]
  for (let it = 0; it < maxIt; it++) {
    const dangling = r.reduce((s, x, i) => s + (out[i] === 0 ? x : 0), 0)
    const next = new Array(n).fill((1 - d) / n + (d * dangling) / n)
    edges.forEach(([a, b]) => (next[b] += (d * r[a]) / out[a]))
    const diff = next.reduce((m, x, i) => Math.max(m, Math.abs(x - r[i])), 0)
    r = next; hist.push(r.slice())
    if (diff < tol) break
  }
  // точное решение: (I − dM) r = (1−d)/n·1, висячие узлы ссылаются на всех
  const M = Array.from({ length: n }, () => new Array(n).fill(0))
  for (let j = 0; j < n; j++) {
    if (out[j] === 0) for (let i = 0; i < n; i++) M[i][j] = 1 / n
  }
  edges.forEach(([a, b]) => (M[b][a] += 1 / out[a]))
  const A = M.map((row, i) => row.map((m, j) => (i === j ? 1 : 0) - d * m))
  const exact = solve(A, new Array(n).fill((1 - d) / n))
  return { r, hist, exact, out, M }
}

function View({ params: p, setParams }: ViewProps<P>) {
  const { n, edges } = useMemo(() => parseGraph(p.graph), [p.graph])
  const [sel, setSel] = useState<number | null>(null)
  const res = useMemo(() => pagerank(n, edges, p.d, p.tol), [n, edges, p.d, p.tol])
  const click = (i: number) => {
    if (sel === null) { setSel(i); return }
    if (sel === i) { setSel(null); return }
    const has = edges.some(([a, b]) => a === sel && b === i)
    const next = has ? edges.filter(([a, b]) => !(a === sel && b === i)) : [...edges, [sel, i] as [number, number]]
    setParams({ graph: serialize(n, next) }); setSel(null)
  }
  const order = res.r.map((x, i) => [x, i] as const).sort((a, b) => b[0] - a[0])
  const histRows = res.hist.map((r, k) => ({ k, ...Object.fromEntries(r.map((x, i) => ['r' + i, x])) }))
  const dangling = res.out.map((o, i) => (o === 0 ? L[i] : null)).filter(Boolean)
  const steps: Step[] = [
    { title: 'Граф ссылок', text: `${n} страниц, ${edges.length} ссылок. Исходящие: ${res.out.map((o, i) => `${L[i]}→${o}`).join(', ')}.${dangling.length ? ` Висячие узлы (без ссылок): ${dangling.join(', ')} — считаем, что они ссылаются на всех.` : ''}` },
    { title: 'Матрица переходов случайного серфера', text: 'Столбец $j$ — куда уходит серфер со страницы $j$: равновероятно по её ссылкам.', tex: `M = \\begin{pmatrix}${res.M.map((r) => r.map((x) => (x ? +x.toFixed(3) : 0)).join('&')).join('\\\\')}\\end{pmatrix}` },
    { title: 'Уравнение PageRank', text: `С вероятностью $d = ${p.d}$ серфер идёт по ссылке, с вероятностью $1-d$ — телепортируется на случайную страницу.`, tex: 'r = \\frac{1-d}{n}\\mathbf 1 + d\\,M r' },
    { title: 'Степенной метод', text: `Начинаем с $r_0 = (1/n,\\ldots)$ и повторяем формулу. Сошлось за **${res.hist.length - 1}** итераций (точность ${p.tol}). Скорость сходимости ~ $d^k$.` },
    { title: 'Проверка прямым решением', text: `Решая линейную систему $(I - dM)r = \\tfrac{1-d}{n}\\mathbf 1$ методом Гаусса, получаем то же: макс. расхождение ${fmt(Math.max(...(res.exact ?? []).map((x, i) => Math.abs(x - res.r[i]))), 2)}.` },
    { title: 'Рейтинг', text: order.map(([x, i], k) => `${k + 1}. ${L[i]} — ${fmt(x, 4)}`).join('; ') },
  ]
  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel title="Граф (размер узла ∝ PageRank)" actions={<>
          <Button onClick={() => n < 10 && setParams({ graph: serialize(n + 1, edges) })} disabled={n >= 10}>+ узел</Button>
          <Button onClick={() => n > 2 && setParams({ graph: serialize(n - 1, edges.filter(([a, b]) => a < n - 1 && b < n - 1)) })} disabled={n <= 2}>− узел</Button>
        </>}>
          <StateGraph n={n} edges={edges.map(([a, b]) => ({ from: a, to: b, w: 1 / res.out[a] }))} labels={L.split('')} nodeValues={res.r} selected={sel} onNodeClick={click} height={340} showWeights={false} />
          <div className="text-[11px] text-fg-3">{sel === null ? 'Клик по узлу, затем по другому — добавить или удалить ссылку.' : `Выбран ${L[sel]}: кликните узел-цель (или ${L[sel]} ещё раз для отмены).`}</div>
        </Panel>
        <Panel title="PageRank" actions={<CsvButton rows={() => res.r.map((x, i) => ({ page: L[i], pagerank: x, exact: res.exact?.[i], out_links: res.out[i] }))} />}>
          <div className="space-y-1.5">
            {order.map(([x, i]) => (
              <div key={i} className="grid grid-cols-[24px_1fr_64px] items-center gap-2 text-[12px]">
                <span className="font-semibold" style={{ color: `var(--s${(i % 8) + 1})` }}>{L[i]}</span>
                <div className="h-3 rounded-r-sm" style={{ width: (x / order[0][0]) * 100 + '%', background: `var(--s${(i % 8) + 1})` }} />
                <span className="num text-right">{fmt(x, 4)}</span>
              </div>
            ))}
          </div>
          <div className="mt-3"><div className="mb-1 text-[11px] text-fg-3">Сходимость степенного метода</div>
            <LineChartBox data={histRows} x="k" height={180} xLabel="итерация" legend={false} series={Array.from({ length: n }, (_, i) => ({ key: 'r' + i, name: L[i], width: 1.5 }))} /></div>
        </Panel>
      </div>
      <StatsCard items={[
        { label: 'Лидер', value: L[order[0][1]], hint: fmt(order[0][0], 4), tone: 'accent' },
        { label: 'Итераций', value: res.hist.length - 1 },
        { label: 'Σ PageRank', value: fmt(res.r.reduce((a, b) => a + b, 0), 6) },
        { label: 'Средний ранг', value: fmt(1 / n, 4), hint: '1/n' },
      ]} />
      <Panel title="Пошаговый расчёт"><Steps steps={steps} /></Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'pagerank',
  name: 'PageRank',
  category: 'markov',
  type: 'analytic',
  View,
  order: 2,
  summary: 'Алгоритм Google как цепь Маркова: случайный серфер на редактируемом графе ссылок. Степенной метод и точное решение.',
  paramsSchema: [
    { key: 'graph', label: 'Граф', kind: 'text', hidden: true, default: '6\n0>1 0>2 1>2 2>0 3>2 4>3 4>5 5>4 1>3' },
    { key: 'd', label: 'd — коэффициент затухания', kind: 'number', min: 0, max: 0.99, step: 0.01, default: 0.85 },
    { key: 'tol', label: 'Точность', kind: 'number', min: 1e-12, max: 1e-2, default: 1e-10, log: true },
  ],
  presets: [
    { name: 'Малая сеть', params: { graph: '6\n0>1 0>2 1>2 2>0 3>2 4>3 4>5 5>4 1>3', d: 0.85 } },
    { name: 'Звезда', params: { graph: '6\n1>0 2>0 3>0 4>0 5>0 0>1', d: 0.85 }, note: 'Все ссылаются на A — но и A передаёт вес B' },
    { name: 'Ловушка (spider trap)', params: { graph: '5\n0>1 1>2 2>3 3>4 4>3', d: 0.85 }, note: 'Без телепортации (d → 1) весь ранг утёк бы в D и E' },
  ],
  explanation: {
    what: 'PageRank моделирует **случайного серфера**: он кликает случайную ссылку на текущей странице, а иногда (с вероятностью $1-d$) телепортируется на случайную страницу. Важность страницы — доля времени, которую серфер на ней проводит, то есть стационарное распределение цепи Маркова.\n\nСтраница важна, если на неё ссылаются важные страницы с малым числом исходящих ссылок. Телепортация делает цепь неприводимой и непериодической, поэтому решение единственно и степенной метод сходится.',
    formulas: [
      { tex: 'PR(i) = \\frac{1-d}{n} + d\\sum_{j \\to i}\\frac{PR(j)}{L(j)}' },
      { tex: 'r = \\big(\\tfrac{1-d}{n}\\mathbf 1\\mathbf 1^\\top + dM\\big) r = G r', caption: 'G — «матрица Google», r — её собственный вектор' },
      { tex: '\\|r_k - r\\|_1 \\le 2\\,d^{\\,k}', caption: 'Скорость сходимости' },
    ],
    watch: 'Добавьте ссылку на слабый узел с сильного — его ранг вырастет заметнее, чем от ссылки со слабого. В «ловушке» уменьшите d: телепортация вытаскивает ранг из замкнутого цикла. При d = 0 все ранги равны 1/n.',
    applications: 'Ранжирование веб-поиска, рекомендательные системы, анализ цитирования научных статей, поиск влиятельных пользователей в соцсетях, ранжирование белков в биологических сетях, «TrustRank» против спама.',
  },
  preview(ctx, w, h, color, fg) {
    const n = 6, pts = Array.from({ length: n }, (_, i) => [w / 2 + 50 * Math.cos((i * 2 * Math.PI) / n), h / 2 + 32 * Math.sin((i * 2 * Math.PI) / n)])
    ctx.strokeStyle = fg; ctx.lineWidth = 1
    ;[[0, 1], [0, 2], [1, 2], [2, 0], [3, 2], [4, 3], [4, 5], [5, 4]].forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(pts[a][0], pts[a][1]); ctx.lineTo(pts[b][0], pts[b][1]); ctx.stroke() })
    const r = [0.18, 0.14, 0.28, 0.12, 0.1, 0.12]
    pts.forEach(([x, y], i) => { ctx.fillStyle = i === 2 ? color : fg; ctx.beginPath(); ctx.arc(x, y, 4 + r[i] * 30, 0, 7); ctx.fill() })
  },
})
