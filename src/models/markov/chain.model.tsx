import { useMemo, type CSSProperties } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { Button, CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { StateGraph } from '../../components/StateGraph'
import { Steps, type Step } from '../../components/Formula'
import { parseMatrix } from './chain.compute'
import { solve, stationaryDistribution, vecMat } from '../../lib/linalg'
import { fmt } from '../../lib/format'

type P = { matrix: string; labels: string; start: number; iterations: number; seed: number }

const texM = (M: number[][]) => `\\begin{pmatrix}${M.map((r) => r.map((x) => +x.toFixed(3)).join('&')).join('\\\\')}\\end{pmatrix}`

function View({ params: p, setParams }: ViewProps<P>) {
  const P = useMemo(() => parseMatrix(p.matrix), [p.matrix])
  const n = P.length
  const labels = p.labels.split(',').map((s) => s.trim())
  const lab = (i: number) => labels[i] || `S${i + 1}`
  const bad = P.some((r) => r.length !== n || r.some((x) => !Number.isFinite(x) || x < 0))
  const rowSums = P.map((r) => r.reduce((a, b) => a + b, 0))
  const notStochastic = !bad && rowSums.some((s) => Math.abs(s - 1) > 1e-6)
  const ok = !bad && !notStochastic
  const st = useMemo(() => (ok ? stationaryDistribution(P) : null), [P, ok])
  const lin = useMemo(() => {
    if (!ok) return null
    // (Pᵀ − I) π = 0, последнее уравнение заменяем на Σπ = 1
    const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => P[j][i] - (i === j ? 1 : 0)))
    A[n - 1] = new Array(n).fill(1)
    const b = new Array(n).fill(0); b[n - 1] = 1
    return { A, b, x: solve(A, b) }
  }, [P, ok, n])
  const pi = st?.pi ?? new Array(n).fill(0)
  const start = Math.min(n - 1, Math.max(0, p.start - 1))
  const sim = useSim('markov', { P, pi, seed: p.seed, start }, p.iterations)
  const s = ok ? sim.snap : null
  const evo = useMemo(() => {
    if (!ok) return []
    let v: number[] = P.map((_, i) => (i === start ? 1 : 0))
    const rows: any[] = []
    for (let k = 0; k <= 30; k++) { rows.push({ k, ...Object.fromEntries(v.map((x, i) => ['p' + i, x])) }); v = vecMat(v, P) }
    return rows
  }, [P, ok, start])
  const set = (i: number, j: number, v: string) => {
    const x = parseFloat(v); if (!Number.isFinite(x)) return
    const M = P.map((r) => r.slice()); M[i][j] = x
    setParams({ matrix: M.map((r) => r.join(' ')).join('\n') })
  }
  const resize = (k: number) => {
    const M = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => P[i]?.[j] ?? 0))
    M.forEach((r, i) => { const sm = r.reduce((a, b) => a + b, 0); if (sm === 0) r[i] = 1 })
    setParams({ matrix: M.map((r) => r.join(' ')).join('\n') })
  }
  const normalize = () => setParams({ matrix: P.map((r) => { const sm = r.reduce((a, b) => a + b, 0) || 1; return r.map((x) => +(x / sm).toFixed(4)).join(' ') }).join('\n') })
  const edges = ok ? P.flatMap((r, i) => r.map((w, j) => ({ from: i, to: j, w }))) : []

  const k = (i: number) => ({ '--k': `var(--s${i + 1})` }) as CSSProperties

  const steps: Step[] = ok && lin ? [
    { title: 'Матрица переходов', text: '$P_{ij}$ — вероятность перейти из состояния $i$ в $j$ за один шаг; каждая строка в сумме даёт 1.', tex: `P = ${texM(P)}` },
    { title: 'Условие стационарности', text: 'Ищем распределение, которое не меняется после шага: $\\pi P = \\pi$. Это левый собственный вектор $P$ с собственным значением 1. Одно уравнение лишнее — заменяем его нормировкой.', tex: `${texM(lin.A)}\\,\\pi^\\top = ${texM(lin.b.map((x) => [x]))}` },
    { title: 'Решение (метод Гаусса)', tex: `\\pi = (${(lin.x ?? []).map((x) => x.toFixed(5)).join(',\\;')})` },
    { title: 'Проверка степенным методом', text: `Итерации $\\pi_{k+1} = \\tfrac12(\\pi_k P + \\pi_k)$ (ленивая цепь сходится и для периодических) сошлись за ${st?.iterations} шагов к тому же вектору. Расхождение: ${fmt(Math.max(...(lin.x ?? []).map((x, i) => Math.abs(x - pi[i]))), 2)}.` },
    { title: 'Интерпретация', text: `Доля времени в состоянии $i$ в долгой симуляции → $\\pi_i$; среднее время возврата $= 1/\\pi_i$: ${pi.map((x, i) => `${lab(i)} — ${fmt(1 / x, 3)}`).join(', ')} шагов.` },
  ] : []

  return (
    <>
      <Panel title="Матрица переходов" actions={<>{[2, 3, 4, 5].map((k) => <Button key={k} active={n === k} onClick={() => resize(k)}>{k}×{k}</Button>)}<Button onClick={normalize}>Нормировать строки</Button></>}>
        <div className="overflow-x-auto">
          <table className="mx">
            <thead><tr><th className="is-dim text-left">из строки в столбец</th>{P.map((_, j) => <th key={j}><i className="key" style={k(j)} />{lab(j)}</th>)}<th className="is-dim">Σ</th></tr></thead>
            <tbody>{P.map((r, i) => (
              <tr key={i}><th className="text-left"><i className="key" style={k(i)} />{lab(i)}</th>
                {r.map((x, j) => <td key={j} className="text-center"><input key={x} defaultValue={x} aria-label={`${lab(i)}, ${lab(j)}`} style={{ '--v': Math.min(1, Math.max(0, x || 0)) } as CSSProperties} className="mx-in" onBlur={(e) => set(i, j, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></td>)}
                <td className={'num px-2 ' + (Math.abs(rowSums[i] - 1) > 1e-6 ? 'text-bad' : 'text-fg-3')}>{fmt(rowSums[i], 3)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        {bad && <Note tone="error">Матрица должна быть квадратной, с неотрицательными числами.</Note>}
        {notStochastic && <Note tone="warn">Суммы строк должны равняться 1 — нажмите «Нормировать строки».</Note>}
      </Panel>
      {ok && <>
        <Panel><RunControls sim={sim} extra={<CsvButton rows={() => pi.map((x, i) => ({ state: lab(i), stationary: x, simulated: s?.freq[i] ?? '' }))} />} /></Panel>
        <StatsCard items={pi.map((x, i) => ({ label: `π(${lab(i)})`, value: fmt(x, 5), hint: `возврат ≈ ${fmt(1 / x, 3)} шагов` }))} />
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Граф состояний (размер узла ∝ π)">
            <StateGraph n={n} edges={edges} labels={P.map((_, i) => lab(i))} nodeValues={pi} active={s?.state ?? null} height={380} />
            {s && <div className="num mt-2 truncate text-[13px] text-fg-3">путь: {s.path.map((x: number) => lab(x)).join(', ')}{s.n > 60 ? ', …' : ''}</div>}
          </Panel>
          <Panel title="Стационарное распределение vs частоты симуляции">
            <div className="space-y-3">
              {pi.map((x, i) => (
                <div key={i} className="grid grid-cols-[minmax(84px,auto)_1fr_112px] items-center gap-3 text-[14px]">
                  <span><i className="key" style={k(i)} />{lab(i)}</span>
                  <div className="space-y-1">
                    <div className="h-2 rounded-full" style={{ width: x * 100 + '%', background: `var(--s${i + 1})` }} />
                    <div className="h-2 rounded-full opacity-45" style={{ width: (s?.freq[i] ?? 0) * 100 + '%', background: `var(--s${i + 1})` }} />
                  </div>
                  <span className="num text-right"><span className="font-medium">{fmt(x, 4)}</span> <span className="text-fg-3">{s ? fmt(s.freq[i], 4) : '—'}</span></span>
                </div>
              ))}
              <p className="text-[13px] text-fg-3">Яркая полоса — π (собственный вектор), бледная — доля времени в симуляции.</p>
            </div>
            <div className="mt-5"><p className="sub">Расстояние полной вариации ½‖частоты − π‖₁ (лог-лог)</p>
              <LineChartBox data={s?.tv ?? []} x="n" logX logY height={190} series={[{ key: 'tv', name: 'TV', width: 1.5 }, { key: 'ref', name: '1/√n', dash: true, color: 'var(--s2)' }]} /></div>
          </Panel>
        </div>
        <Panel title={`Распределение после k шагов из ${lab(start)}`}>
          <LineChartBox data={evo} x="k" height={240} xLabel="шаг k" yDomain={[0, 1]} series={P.map((_, i) => ({ key: 'p' + i, name: lab(i) }))} />
        </Panel>
        <Panel title="Пошаговый расчёт"><Steps steps={steps} /></Panel>
      </>}
    </>
  )
}

export const model = defineModel<P>({
  id: 'markov-chain',
  name: 'Цепь Маркова',
  category: 'markov',
  type: 'stochastic',
  View,
  order: 1,
  summary: 'Задайте матрицу переходов до 5 состояний: граф, стационарное распределение через собственный вектор и проверка симуляцией.',
  paramsSchema: [
    { key: 'matrix', label: 'Матрица', kind: 'text', hidden: true, default: '0.9 0.075 0.025\n0.15 0.8 0.05\n0.25 0.25 0.5' },
    { key: 'labels', label: 'Названия состояний (через запятую)', kind: 'text', default: 'Рост, Спад, Стагнация' },
    { key: 'start', label: 'Начальное состояние (номер)', kind: 'number', min: 1, max: 5, step: 1, integer: true, default: 1 },
    { key: 'iterations', label: 'Шагов симуляции', kind: 'number', min: 1000, max: 1000000, default: 100000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 3, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Рынок: бык/медведь', params: { matrix: '0.9 0.075 0.025\n0.15 0.8 0.05\n0.25 0.25 0.5', labels: 'Рост, Спад, Стагнация' } },
    { name: 'Погода', params: { matrix: '0.7 0.2 0.1\n0.3 0.4 0.3\n0.2 0.3 0.5', labels: 'Солнце, Облачно, Дождь' } },
    { name: 'Периодическая', params: { matrix: '0 1 0\n0 0 1\n1 0 0', labels: 'A, B, C' }, note: 'Распределение P^k не сходится (колеблется), но π = (1/3, 1/3, 1/3) существует' },
    { name: 'Случайное блуждание', params: { matrix: '0.5 0.5 0 0 0\n0.25 0.5 0.25 0 0\n0 0.25 0.5 0.25 0\n0 0 0.25 0.5 0.25\n0 0 0 0.5 0.5', labels: '1, 2, 3, 4, 5' } },
  ],
  explanation: {
    what: 'Цепь Маркова — система, которая прыгает между состояниями, причём вероятность следующего шага зависит **только от текущего** состояния. Если из любого состояния можно добраться до любого (неприводимость) и нет строгой периодичности, распределение $\\pi_k = \\pi_0 P^k$ сходится к единственному стационарному $\\pi$, независимо от старта.\n\n$\\pi$ — левый собственный вектор матрицы $P$ с собственным значением 1. По эргодической теореме доля времени, которую одна длинная траектория проводит в состоянии $i$, тоже стремится к $\\pi_i$.',
    formulas: [
      { tex: 'P(X_{n+1}=j \\mid X_n = i, X_{n-1},\\ldots) = P_{ij}' },
      { tex: '\\pi P = \\pi,\\qquad \\sum_i \\pi_i = 1' },
      { tex: '\\pi_k = \\pi_0 P^k \\xrightarrow[k\\to\\infty]{} \\pi,\\qquad \\mathbb E[T_{ii}] = \\frac{1}{\\pi_i}' },
    ],
    watch: 'График «после k шагов» показывает, как быстро забывается стартовое состояние (скорость задаёт второе по модулю собственное значение). Для периодической цепи кривые колеблются и не сходятся, хотя средние частоты симуляции к π всё равно сходятся. Расстояние вариации падает примерно как $1/\\sqrt n$.',
    applications: 'Кредитные рейтинги (матрицы миграции), режимы рынка, модели клиентского поведения и оттока, PageRank, генерация текста, MCMC-сэмплирование в байесовской статистике, генетика, теория очередей.',
  },
  preview(ctx, w, h, color, fg) {
    const pts = [[w / 2, 18], [w / 2 - 55, h - 18], [w / 2 + 55, h - 18]]
    ctx.strokeStyle = fg; ctx.lineWidth = 1.5
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) { ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[j][0], pts[j][1]); ctx.stroke() }
    pts.forEach(([x, y], i) => { ctx.fillStyle = i ? fg : color; ctx.beginPath(); ctx.arc(x, y, i ? 9 : 13, 0, 7); ctx.fill() })
  },
})
