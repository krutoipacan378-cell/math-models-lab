import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart, LineChartBox } from '../../components/charts'
import { Histogram } from '../../components/CanvasCharts'
import { mmc } from './queue.compute'
import { fmt, pct } from '../../lib/format'

type P = { lambda: number; mu: number; c: number; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  const th = mmc(p.lambda, p.mu, p.c)
  const sim = useSim('queue', { lambda: p.lambda, mu: p.mu, c: p.c, seed: p.seed, warmup: Math.min(1000, Math.floor(p.iterations / 20)) }, p.iterations)
  const s = sim.snap
  const overlay = s && p.c === 1 && th.stable ? s.hist.map((b: any) => ({ x: b.x, y: (p.mu - p.lambda) * Math.exp(-(p.mu - p.lambda) * b.x) })) : undefined
  return (
    <>
      {!th.stable && <Note tone="error">ρ = λ/(c·μ) = {fmt(th.rho, 3)} ≥ 1: очередь нестабильна и растёт бесконечно. Симуляция покажет рост, формул стационарного режима нет.</Note>}
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ customers: h.n, L_estimate: h.est, L_exact: th.stable ? th.L : '' }))} />} /></Panel>
      <StatsCard cols={3} items={[
        { label: 'L — ср. число в системе', value: s ? fmt(s.L, 4) : '—', hint: th.stable ? `формула: ${fmt(th.L, 4)}` : undefined, tone: 'accent' },
        { label: 'W — ср. время в системе', value: s ? fmt(s.W, 4) : '—', hint: th.stable ? `формула: ${fmt(th.W, 4)}` : undefined },
        { label: 'Wq — ср. ожидание', value: s ? fmt(s.Wq, 4) : '—', hint: th.stable ? `формула: ${fmt(th.Wq, 4)}` : undefined },
        { label: 'P(ждать)', value: s ? pct(s.pWait, 1) : '—', hint: th.stable ? `Эрланг C: ${pct(th.C, 1)}` : undefined },
        { label: 'ρ — загрузка', value: pct(th.rho, 1), tone: th.rho >= 1 ? 'bad' : th.rho > 0.9 ? 'bad' : undefined },
        { label: 'Закон Литтла L = λW', value: s ? `${fmt(s.L, 3)} ≈ ${fmt(s.lambdaHat * s.W, 3)}` : '—' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Число клиентов в системе (первые 400 прибытий)">
          <LineChartBox data={s?.trace ?? []} x="t" height={260} xLabel="время" series={[{ key: 'N', name: 'N(t)', step: true, area: true, width: 1.5 }]} refY={th.stable ? [{ v: th.L, label: 'L' }, { v: p.c, label: 'серверов', color: 'var(--s2)' }] : []} />
        </Panel>
        <Panel title="Сходимость L к формуле"><ConvergenceChart history={s?.history ?? []} exact={th.stable ? th.L : null} label="L (оценка)" height={232} /></Panel>
      </div>
      <Panel title="Распределение времени в системе">
        <Histogram bins={s?.hist ?? []} height={200} overlay={overlay} overlayLabel="Exp(μ − λ) для M/M/1" xLabel="время в системе" refLines={th.stable ? [{ v: th.W, label: 'W' }] : []} />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'mmc-queue',
  name: 'Очередь M/M/1 и M/M/c',
  category: 'markov',
  type: 'stochastic',
  View,
  order: 3,
  summary: 'Кассы и серверы: пуассоновский поток клиентов, экспоненциальное обслуживание. Симуляция против формул Эрланга и закона Литтла.',
  paramsSchema: [
    { key: 'lambda', label: 'λ — интенсивность прихода', kind: 'number', min: 0.05, max: 20, step: 0.05, default: 0.8 },
    { key: 'mu', label: 'μ — интенсивность обслуживания (на сервер)', kind: 'number', min: 0.05, max: 10, step: 0.05, default: 1 },
    { key: 'c', label: 'c — число серверов (касс)', kind: 'number', min: 1, max: 20, step: 1, integer: true, default: 1 },
    { key: 'iterations', label: 'Клиентов', kind: 'number', min: 1000, max: 1000000, default: 200000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 10, integer: true, step: 1 },
  ],
  presets: [
    { name: 'M/M/1, ρ = 0.8', params: { lambda: 0.8, mu: 1, c: 1 }, note: 'L = ρ/(1−ρ) = 4' },
    { name: 'Перегрузка ρ = 0.95', params: { lambda: 0.95, mu: 1, c: 1, iterations: 500000 }, note: 'L = 19: близко к 100% загрузки очередь взрывается' },
    { name: 'Супермаркет: 3 кассы', params: { lambda: 2.4, mu: 1, c: 3 } },
    { name: '1 быстрая vs 3 медленные', params: { lambda: 2.4, mu: 3, c: 1 }, note: 'Сравните с пресетом «3 кассы»: та же мощность, но W меньше' },
  ],
  exactAnswer: (p) => { const t = mmc(p.lambda, p.mu, p.c); return t.stable ? t.L : null },
  explanation: {
    what: 'Клиенты приходят пуассоновским потоком с интенсивностью $\\lambda$, обслуживание длится экспоненциальное время со средним $1/\\mu$, работают $c$ серверов, очередь общая (FCFS). Система — цепь Маркова с непрерывным временем по числу клиентов; её стационарное распределение даёт формулы Эрланга.\n\nСимуляция — дискретно-событийная: каждый клиент идёт к серверу, освобождающемуся раньше всех. Первые клиенты (прогрев) отбрасываются, чтобы убрать влияние пустого старта.',
    formulas: [
      { tex: '\\rho = \\frac{\\lambda}{c\\mu} < 1', caption: 'Условие стабильности' },
      { tex: '\\text{M/M/1: }\\; L = \\frac{\\rho}{1-\\rho},\\quad W = \\frac{1}{\\mu - \\lambda},\\quad W_q = \\frac{\\rho}{\\mu-\\lambda}' },
      { tex: 'C(c,a) = \\frac{\\frac{a^c}{c!}\\frac{1}{1-\\rho}}{\\sum_{k=0}^{c-1}\\frac{a^k}{k!} + \\frac{a^c}{c!}\\frac{1}{1-\\rho}},\\quad a = \\frac\\lambda\\mu', caption: 'Эрланг C — вероятность ждать' },
      { tex: 'L = \\lambda W', caption: 'Закон Литтла (верен для любой стабильной системы)' },
    ],
    watch: 'Главный урок — нелинейность: при ρ = 0.8 в среднем 4 клиента, при 0.95 — уже 19. Сходимость оценки медленная при высокой загрузке: длинные очереди коррелированы. Сравните пресеты «3 кассы» и «1 быстрая»: одна быстрая касса даёт меньшее время в системе, но вероятность ждать выше. Для M/M/1 время в системе экспоненциально с параметром μ − λ (кривая на гистограмме).',
    applications: 'Планирование касс, колл-центров (сколько операторов нанять), серверов и балансировщиков нагрузки, больничных приёмных, светофоров и платных дорог, сетей передачи данных.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.strokeStyle = fg; ctx.lineWidth = 1.5
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i < 2 ? color : fg; ctx.beginPath(); ctx.arc(30 + i * 22, h / 2, 7, 0, 7); ctx.fill() }
    ctx.strokeRect(w - 70, h / 2 - 22, 44, 44); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(w - 48, h / 2, 9, 0, 7); ctx.fill()
  },
})
