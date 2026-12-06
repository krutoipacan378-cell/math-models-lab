import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { Histogram } from '../../components/CanvasCharts'
import { normPdf } from '../../lib/stats'
import { tryCompile } from '../../lib/userFn'
import { fmt } from '../../lib/format'

type P = { dist: string; n: number; iterations: number; seed: number; expr: string; a: number; b: number }

function View({ params: p }: ViewProps<P>) {
  const custom = p.dist === 'custom'
  const err = custom ? tryCompile(p.expr).error ?? (p.b <= p.a ? 'Нужно a < b' : undefined) : undefined
  const sim = useSim('clt', { dist: p.dist, n: p.n, seed: p.seed, expr: p.expr, a: p.a, b: p.b }, p.iterations)
  const s = sim.snap
  const overlay = s ? s.hz.map((b: any) => ({ x: b.x, y: normPdf(b.x) })) : undefined
  return (
    <>
      {err && <Note tone="error">Ошибка в плотности: {err}</Note>}
      <Panel><RunControls sim={sim} disabled={!!err} extra={<CsvButton rows={() => (s?.hz ?? []).map((b: any) => ({ z_from: b.x0, z_to: b.x1, count: b.count, density: b.density, normal_pdf: normPdf(b.x) }))} />} /></Panel>
      <StatsCard items={[
        { label: 'Среднее средних', value: s ? fmt(s.meanOfMeans, 4) : '—', hint: s ? `μ = ${fmt(s.mom.mean, 4)}` : undefined, tone: 'accent' },
        { label: 'SD средних', value: s ? fmt(s.sdOfMeans, 4) : '—', hint: s ? `σ/√n = ${fmt(s.mom.sd / Math.sqrt(p.n), 4)}` : undefined },
        { label: 'Асимметрия', value: s ? fmt(s.skew, 3) : '—', hint: '→ 0 у нормального' },
        { label: 'Эксцесс', value: s ? fmt(s.kurt, 3) : '—', hint: '→ 0 у нормального' },
        { label: 'Выборок', value: s ? s.k.toLocaleString('ru-RU') : '—', hint: `по n = ${p.n}` },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Исходное распределение (отдельные наблюдения)"><Histogram bins={s?.hraw ?? []} height={280} color="var(--s2)" /></Panel>
        <Panel title={`Стандартизованные средние (x̄ − μ)/(σ/√n), n = ${p.n}`}>
          <Histogram bins={s?.hz ?? []} height={280} overlay={overlay} overlayLabel="𝒩(0, 1)" />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'clt',
  name: 'Центральная предельная теорема',
  category: 'stats',
  type: 'stochastic',
  View,
  order: 1,
  summary: 'Возьмите любое распределение — даже кривое и двугорбое — и усредняйте выборки: распределение средних становится нормальным.',
  paramsSchema: [
    { key: 'dist', label: 'Распределение', kind: 'select', default: 'exponential', options: [
      { value: 'uniform', label: 'Равномерное U(0, 1)' }, { value: 'exponential', label: 'Экспоненциальное Exp(1)' }, { value: 'bimodal', label: 'Двугорбое (смесь нормальных)' },
      { value: 'bernoulli', label: 'Бернулли p = 0.2' }, { value: 'dice', label: 'Игральная кость' }, { value: 'lognormal', label: 'Логнормальное (тяжёлый хвост)' }, { value: 'custom', label: 'Своё: плотность f(x)' }] },
    { key: 'expr', label: 'Плотность f(x) (без нормировки)', kind: 'text', default: 'abs(sin(3x)) + 0.2', showIf: (p) => p.dist === 'custom' },
    { key: 'a', label: 'a', kind: 'number', min: -10, max: 10, step: 0.1, default: 0, showIf: (p) => p.dist === 'custom' },
    { key: 'b', label: 'b', kind: 'number', min: -10, max: 10, step: 0.1, default: 3, showIf: (p) => p.dist === 'custom' },
    { key: 'n', label: 'n — размер выборки', kind: 'number', min: 1, max: 200, step: 1, integer: true, default: 5 },
    { key: 'iterations', label: 'Число выборок', kind: 'number', min: 1000, max: 1000000, default: 20000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 6, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Экспонента, n = 1', params: { dist: 'exponential', n: 1 }, note: 'Ещё совсем не нормально' },
    { name: 'Экспонента, n = 30', params: { dist: 'exponential', n: 30 }, note: 'Правило «n ≥ 30» — небольшая асимметрия остаётся' },
    { name: 'Кость, n = 2', params: { dist: 'dice', n: 2 }, note: 'Сумма двух костей — уже «треугольник»' },
    { name: 'Логнормальное, n = 50', params: { dist: 'lognormal', n: 50 }, note: 'Тяжёлый хвост: сходимость медленная' },
  ],
  explanation: {
    what: 'ЦПТ утверждает: если наблюдения независимы и имеют конечную дисперсию $\\sigma^2$, то среднее $n$ наблюдений приближённо нормально со средним $\\mu$ и стандартным отклонением $\\sigma/\\sqrt n$ — **независимо от формы исходного распределения**. Поэтому нормальное распределение так часто встречается в природе: многие величины — суммы множества малых независимых вкладов.\n\nСкорость сходимости зависит от асимметрии: для симметричных распределений хватает $n\\approx5$, для скошенных нужно больше.',
    formulas: [
      { tex: '\\frac{\\bar X_n - \\mu}{\\sigma/\\sqrt n} \\xrightarrow{d} \\mathcal N(0,1)' },
      { tex: '\\mathbb E[\\bar X_n] = \\mu,\\qquad \\operatorname{SD}(\\bar X_n) = \\frac{\\sigma}{\\sqrt n}' },
      { tex: '\\gamma_1(\\bar X_n) = \\frac{\\gamma_1}{\\sqrt n},\\qquad \\gamma_2(\\bar X_n) = \\frac{\\gamma_2}{n}', caption: 'Асимметрия и эксцесс средних убывают' },
    ],
    watch: 'Слева — исходное распределение, справа — гистограмма стандартизованных средних и кривая $\\mathcal N(0,1)$. Увеличивайте $n$: асимметрия падает как $1/\\sqrt n$. Для Бернулли и кости видна «решётка» — средние принимают дискретные значения, но огибающая всё равно нормальная. Для логнормального распределения хвост мешает долго.',
    applications: 'Доверительные интервалы и t-тесты, контроль качества (контрольные карты), опросы и A/B-тесты, ошибки измерений, агрегирование рисков в страховании, обоснование нормальности в физике и биологии.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.strokeStyle = fg; ctx.lineWidth = 1.5; ctx.beginPath()
    for (let i = 0; i <= 60; i++) { const x = i / 60 * 4; const X = (i / 60) * (w / 2 - 10), Y = h - 6 - Math.exp(-x) * (h - 12); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
    ctx.stroke()
    for (let i = 0; i < 24; i++) { const z = -3 + (i / 24) * 6, d = Math.exp(-z * z / 2); ctx.fillStyle = color; ctx.globalAlpha = 0.8; ctx.fillRect(w / 2 + 6 + i * ((w / 2 - 12) / 24), h - 6 - d * (h - 14), (w / 2 - 12) / 24 - 1, d * (h - 14)) }
    ctx.globalAlpha = 1
  },
})
