import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { birthdayExact } from './birthday.compute'
import { fmt, pct } from '../../lib/format'

type P = { days: number; groupN: number; iterations: number; seed: number }
const MAXN = 100

function View({ params: p }: ViewProps<P>) {
  const sim = useSim('birthday', { days: p.days, maxN: MAXN, seed: p.seed }, p.iterations)
  const s = sim.snap
  const exactRows = Array.from({ length: MAXN }, (_, i) => ({ n: i + 1, exact: birthdayExact(i + 1, p.days) }))
  const rows = s?.rows ?? exactRows
  const half = exactRows.find((r) => r.exact >= 0.5)?.n
  const p99 = exactRows.find((r) => r.exact >= 0.99)?.n
  const g = Math.min(MAXN, p.groupN)
  const sel = s?.rows[g - 1]
  const pmf = rows.map((r: any, i: number) => ({ n: r.n, exact: r.exact - (i ? rows[i - 1].exact : 0), mc: s ? r.mc - (i ? rows[i - 1].mc : 0) : undefined }))
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => rows.map((r: any) => ({ n: r.n, p_exact: r.exact, p_mc: r.mc ?? '' }))} />} /></Panel>
      <StatsCard items={[
        { label: `P(совпадение), n = ${g}`, value: pct(birthdayExact(g, p.days)), tone: 'accent', hint: 'точно' },
        { label: `Монте-Карло, n = ${g}`, value: sel ? pct(sel.mc) : '—', hint: sel ? `ДИ ${pct(sel.lo)} … ${pct(sel.hi)}` : undefined },
        { label: 'Порог 50%', value: half ? `n = ${half}` : '> 100', hint: half ? pct(birthdayExact(half, p.days)) : undefined },
        { label: 'Порог 99%', value: p99 ? `n = ${p99}` : '> 100' },
        { label: 'Приближение', value: pct(1 - Math.exp((-g * (g - 1)) / (2 * p.days))), hint: '1 − exp(−n(n−1)/2d)' },
      ]} />
      <Panel title="Вероятность хотя бы одного совпадения от размера группы">
        <LineChartBox data={rows} x="n" height={300} xLabel="размер группы n" yDomain={[0, 1]}
          series={[{ key: 'exact', name: 'точная формула', color: 'var(--s2)', dash: true }, ...(s ? [{ key: 'mc', name: 'Монте-Карло', color: 'var(--s1)' }] : [])]}
          refY={[{ v: 0.5, label: '50%' }]} refX={[...(half ? [{ v: half, label: `n=${half}` }] : []), { v: g, color: 'var(--accent)', dash: false }]} />
      </Panel>
      <Panel title="На каком человеке случается первое совпадение">
        <LineChartBox data={pmf} x="n" height={220} xLabel="номер человека" series={[{ key: 'exact', name: 'точно', color: 'var(--s2)', dash: true }, ...(s ? [{ key: 'mc', name: 'Монте-Карло', color: 'var(--s1)' }] : [])]} />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'birthday',
  name: 'Парадокс дней рождения',
  category: 'montecarlo',
  type: 'stochastic',
  View,
  order: 4,
  summary: 'Сколько людей нужно, чтобы у двоих совпал день рождения с вероятностью 50%? Всего 23.',
  paramsSchema: [
    { key: 'days', label: 'Дней в году', kind: 'number', min: 10, max: 1000, step: 1, integer: true, default: 365 },
    { key: 'groupN', label: 'Размер группы (для карточки)', kind: 'number', min: 2, max: 100, step: 1, integer: true, default: 23 },
    { key: 'iterations', label: 'Испытаний', kind: 'number', min: 1000, max: 1000000, default: 50000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 11, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Класс из 23', params: { days: 365, groupN: 23 } },
    { name: 'Марс (687 сол)', params: { days: 687, groupN: 31 } },
    { name: 'Хеш-коллизии (d=256)', params: { days: 256, groupN: 20 }, note: 'Атака «дней рождения»: для d значений коллизия ~ через √d' },
  ],
  exactAnswer: (p) => birthdayExact(p.groupN, p.days),
  explanation: {
    what: 'Совпадение ищется у **любой** пары, а пар в группе из $n$ человек — $\\binom n2$; при $n=23$ это уже 253 пары. Поэтому вероятность растёт гораздо быстрее, чем подсказывает интуиция.\n\nСимуляция на каждом испытании добавляет людей по одному до первого совпадения: если оно случилось на $k$-м человеке, то все группы размера $n \\ge k$ содержат совпадение — одно испытание даёт ответ сразу для всех $n$.',
    formulas: [
      { tex: 'P(n) = 1 - \\prod_{i=0}^{n-1}\\frac{d-i}{d} = 1 - \\frac{d!}{(d-n)!\\,d^n}' },
      { tex: 'P(n) \\approx 1 - e^{-n(n-1)/(2d)}', caption: 'Приближение через число пар' },
      { tex: 'n_{50\\%} \\approx \\sqrt{2d\\ln 2} \\approx 1.18\\sqrt d' },
    ],
    watch: 'Кривая похожа на S-образную: при $n=23$ пересекает 50%, при $n=57$ — уже 99%. Оранжевый пунктир — формула, синяя линия — частоты из симуляции. Нижний график — распределение номера первого совпадения, у него мода около $\\sqrt d$.',
    applications: 'Криптография (атака «дней рождения» на хеш-функции: коллизия у n-битного хеша находится примерно за $2^{n/2}$ попыток), оценка коллизий UUID и ключей в хеш-таблицах, дедупликация данных.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.strokeStyle = fg; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke(); ctx.setLineDash([])
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath()
    for (let n = 1; n <= 80; n++) { const X = (n / 80) * w, Y = h - 4 - birthdayExact(n, 365) * (h - 8); n > 1 ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
    ctx.stroke()
  },
})
