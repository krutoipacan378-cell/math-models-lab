import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Legend, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart, LineChartBox } from '../../components/charts'
import { Histogram } from '../../components/CanvasCharts'
import { fmt, pct } from '../../lib/format'
import { linspace } from '../../lib/stats'
import { expectedRevenue, fpaBid } from './auction.compute'

type P = { n: number; r: number; rho: number; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  const sim = useSim('auction', { n: p.n, r: p.r, rho: p.rho, seed: p.seed }, p.iterations, () => {})
  const s = sim.snap
  const revTheory = expectedRevenue(p.n, p.r)
  const bidRows = linspace(0, 1, 101).map((v) => ({ v, fpa: fpaBid(v, p.n, p.r, p.rho), spa: v >= p.r ? v : 0, neutral: fpaBid(v, p.n, p.r, 1) }))
  const revR = linspace(0, 0.95, 96).map((r) => ({ r, rev: expectedRevenue(p.n, r) }))
  const neutral = p.rho === 1
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => bidRows} label="CSV функции ставок" />} /></Panel>
      <StatsCard items={[
        { label: 'Доход: первая цена', value: s ? fmt(s.fpa, 4) : '—', hint: s ? `± ${fmt(s.fpaHalf, 2)} · σ = ${fmt(s.fpaSd, 3)}` : undefined, tone: 'accent' },
        { label: 'Доход: вторая цена', value: s ? fmt(s.spa, 4) : '—', hint: s ? `± ${fmt(s.spaHalf, 2)} · σ = ${fmt(s.spaSd, 3)}` : undefined },
        { label: 'Теория (нейтр. к риску)', value: fmt(revTheory, 4), hint: p.r === 0 ? '(n−1)/(n+1)' : 'с резервной ценой' },
        { label: 'Лот продан', value: s ? pct(s.sold, 1) : '—', hint: `теория ${pct(1 - p.r ** p.n, 1)}` },
        { label: 'Излишек победителя', value: s ? `${fmt(s.surF, 3)} / ${fmt(s.surS, 3)}` : '—', hint: '1-я / 2-я цена' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Равновесные ставки b(v)">
          <LineChartBox data={bidRows} x="v" height={280} xLabel="ценность v" yLabel="ставка" xDomain={[0, 1]} yDomain={[0, 1]}
            series={[
              { key: 'spa', name: 'вторая цена: b = v (честно)', color: 'var(--s2)' },
              { key: 'fpa', name: neutral ? `первая цена: b = ${p.r ? '…' : `${p.n - 1}/${p.n}·v`}` : `первая цена, ρ = ${p.rho}`, color: 'var(--s1)' },
              ...(neutral ? [] : [{ key: 'neutral', name: 'первая цена, ρ = 1', color: 'var(--fg-3)', dash: true }]),
            ]} legend />
        </Panel>
        <Panel title="Распределение дохода продавца">
          <div className="mb-1"><Legend items={[{ label: 'первая цена', color: 'var(--s1)' }, { label: 'вторая цена', color: 'var(--s2)' }]} /></div>
          <Histogram bins={s?.hF ?? []} height={130} color="var(--s1)" xLabel="" refLines={[{ v: s?.fpa ?? 0, label: 'среднее' }]} />
          <Histogram bins={s?.hS ?? []} height={130} color="var(--s2)" xLabel="доход" refLines={[{ v: s?.spa ?? 0, label: 'среднее' }]} />
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Сходимость: первая цена"><ConvergenceChart history={s?.histF ?? []} exact={neutral ? revTheory : null} label="доход" height={200} /></Panel>
        <Panel title="Сходимость: вторая цена"><ConvergenceChart history={s?.histS ?? []} exact={revTheory} label="доход" height={200} /></Panel>
      </div>
      <Panel title="Ожидаемый доход vs резервная цена (теория)">
        <LineChartBox data={revR} x="r" height={200} xLabel="резервная цена r" yLabel="E[доход]" series={[{ key: 'rev', name: 'доход', color: 'var(--s1)' }]}
          refX={[{ v: 0.5, label: 'оптимум r* = 1/2' }, { v: p.r, color: 'var(--fg-3)', label: 'текущая' }]} />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'auctions',
  name: 'Аукционы',
  category: 'games',
  type: 'stochastic',
  View,
  order: 4,
  summary: 'Аукцион первой цены против второй: рациональные участники, симуляция дохода продавца и теорема об эквивалентности доходов.',
  paramsSchema: [
    { key: 'n', label: 'Участников n', kind: 'number', min: 2, max: 20, step: 1, default: 3 },
    { key: 'r', label: 'Резервная цена r', kind: 'number', min: 0, max: 0.9, step: 0.05, default: 0 },
    { key: 'rho', label: 'ρ — отношение к риску (1 = нейтрален)', kind: 'number', min: 0.2, max: 1, step: 0.05, default: 1, hint: 'Полезность u(x)=x^ρ, меньше ρ — сильнее неприятие риска' },
    { key: 'iterations', label: 'Аукционов', kind: 'number', min: 1000, max: 1000000, step: 1000, default: 100000, log: true },
    { key: 'seed', label: 'Seed', kind: 'number', min: 1, max: 9999, step: 1, default: 7 },
  ],
  presets: [
    { name: 'Эквивалентность доходов', params: { n: 3, r: 0, rho: 1 }, note: 'Оба формата дают (n−1)/(n+1) = 0.5' },
    { name: 'Оптимальный резерв', params: { n: 2, r: 0.5, rho: 1 }, note: 'Майерсон: r* = 1/2 поднимает доход с 1/3 до 5/12' },
    { name: 'Боязнь риска', params: { n: 3, r: 0, rho: 0.5 }, note: 'Первая цена выгоднее продавцу' },
  ],
  explanation: {
    what: 'Есть $n$ участников, у каждого частная ценность лота $v_i \\sim U[0,1]$. В **аукционе второй цены** (Викри) побеждает высшая ставка, но платит вторую по величине — честная ставка $b=v$ доминирующая стратегия. В **аукционе первой цены** победитель платит свою ставку, поэтому все «занижают»: в равновесии $b(v)=\\frac{n-1}{n}v$.\n\nСимулятор разыгрывает тысячи аукционов с равновесными ставками и сравнивает доход продавца.',
    formulas: [
      { tex: 'b^{I}(v) = \\frac{n-1}{n}\\,v,\\qquad b^{II}(v)=v', caption: 'Равновесные ставки (r = 0)' },
      { tex: '\\mathbb E[R] = \\mathbb E[v_{(2)}] = \\frac{n-1}{n+1}', caption: 'Теорема об эквивалентности доходов' },
      { tex: '\\mathbb E[R](r) = \\frac{2n\\,(1-r^{n+1})}{n+1} - (1-r^n),\\quad r^* = \\tfrac12', caption: 'Доход с резервной ценой' },
      { tex: 'b^{I}_\\rho(v) = \\frac{n-1}{n-1+\\rho}\\,v', caption: 'Первая цена при CRRA-полезности x^ρ' },
    ],
    watch: 'Средние доходы двух форматов совпадают, но разброс разный: во второй цене доход «шумнее» (σ больше). Резервная цена 1/2 повышает ожидаемый доход, хотя иногда лот не продаётся. При ρ < 1 участники боятся проиграть и поднимают ставки в первой цене — эквивалентность ломается в пользу продавца.',
    applications: 'Продажа рекламы (Google, Яндекс — обобщённая вторая цена), спектральные аукционы, госзакупки, eBay (proxy-bidding ≈ вторая цена), аукционы произведений искусства, электроэнергетические рынки.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.lineWidth = 2
    for (const [f, c] of [[(v: number) => v, fg], [(v: number) => (2 / 3) * v, color]] as const) { ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(4, h - 4); ctx.lineTo(w - 4, h - 4 - f(1) * (h - 8)); ctx.stroke() }
  },
})
