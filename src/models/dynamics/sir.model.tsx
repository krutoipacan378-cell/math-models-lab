import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { rk4Step } from '../../lib/ode'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { PhasePortrait } from '../../components/CanvasCharts'
import { fmt, int, pct } from '../../lib/format'

type P = { model: string; R0: number; D: number; inc: number; N: number; I0: number; vacc: number; q: number; qStart: number; qDays: number; T: number }

export function simulateEpidemic(p: P, interventions = true) {
  const gamma = 1 / p.D, sigma = 1 / p.inc, beta = p.R0 * gamma
  const seir = p.model === 'SEIR'
  const v = interventions ? p.vacc : 0
  const N = p.N
  let y = [N * (1 - v) - p.I0, 0, p.I0, N * v] // S, E, I, R
  if (!seir) y = [N * (1 - v) - p.I0, 0, p.I0, N * v]
  const b = (t: number) => (interventions && p.q > 0 && t >= p.qStart && t < p.qStart + p.qDays ? beta * (1 - p.q) : beta)
  const f = (t: number, [S, E, I]: number[]) => {
    const inf = (b(t) * S * I) / N
    return seir ? [-inf, inf - sigma * E, sigma * E - gamma * I, gamma * I] : [-inf, 0, inf - gamma * I, gamma * I]
  }
  const h = 0.1, rows: { t: number; S: number; E: number; I: number; R: number; Reff: number }[] = []
  const steps = Math.round(p.T / h)
  for (let k = 0; k <= steps; k++) {
    const t = k * h
    if (k % 10 === 0) rows.push({ t, S: y[0], E: y[1], I: y[2], R: y[3], Reff: (b(t) / gamma) * (y[0] / N) })
    y = rk4Step(f, t, y, h).map((x) => Math.max(0, x))
  }
  return rows
}

/** Финальный размер эпидемии SIR: s∞ = s₀·exp(−R0·(1 − s∞ − r₀)) */
export function finalSize(R0: number, s0: number) {
  let s = 0.5
  for (let i = 0; i < 500; i++) s = s0 * Math.exp(-R0 * (1 - s))
  return s
}

function View({ params: p, setParams }: ViewProps<P>) {
  const rows = useMemo(() => simulateEpidemic(p, true), [p])
  const base = useMemo(() => simulateEpidemic(p, false), [p])
  const pb = usePlayback(rows.length, { autoplay: true })
  const cur = rows[Math.min(pb.idx, rows.length - 1)]
  const peak = rows.reduce((m, r) => (r.I > m.I ? r : m), rows[0])
  const peakBase = base.reduce((m, r) => (r.I > m.I ? r : m), base[0])
  const last = rows[rows.length - 1]
  const infected = p.N - last.S - p.N * p.vacc
  const infectedBase = p.N - base[base.length - 1].S
  const hit = Math.max(0, 1 - 1 / p.R0)
  const sInf = finalSize(p.R0, 1)
  const data = rows.map((r, i) => ({ ...r, Ibase: base[i]?.I }))
  const seir = p.model === 'SEIR'
  return (
    <>
      <Panel><PlaybackBar pb={pb} n={rows.length} label={`день ${Math.round(cur.t)}`} /></Panel>
      <StatsCard items={[
        { label: 'Пик заражённых', value: int(peak.I), hint: `день ${Math.round(peak.t)} · ${pct(peak.I / p.N, 1)}`, tone: 'accent' },
        { label: 'Пик без мер', value: int(peakBase.I), hint: `день ${Math.round(peakBase.t)}` },
        { label: 'Переболело всего', value: pct(infected / p.N, 1), hint: `без мер ${pct(infectedBase / p.N, 1)}` },
        { label: 'Финальный размер (формула)', value: pct(1 - sInf, 1), hint: <>SIR без мер: s∞ = e<sup>−R0(1−s∞)</sup></> },
        { label: 'Порог коллективного иммунитета', value: pct(hit, 1), hint: '1 − 1/R0' },
        { label: 'R эффективное сейчас', value: fmt(cur.Reff, 3), tone: cur.Reff > 1 ? 'bad' : 'good' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Динамика эпидемии" actions={<CsvButton rows={() => rows.map((r) => ({ day: r.t, S: r.S, E: r.E, I: r.I, R: r.R, R_eff: r.Reff }))} />}>
          <LineChartBox data={data} x="t" height={320} xLabel="дни"
            series={[{ key: 'S', name: 'S — восприимчивые', color: 'var(--s1)' }, ...(seir ? [{ key: 'E', name: 'E — латентные', color: 'var(--s4)' }] : []), { key: 'I', name: 'I — заражённые', color: 'var(--s8)' }, { key: 'R', name: 'R — переболевшие/привитые', color: 'var(--s3)' }, { key: 'Ibase', name: 'I без мер', color: 'var(--fg-3)', dash: true, width: 1.5 }]}
            refX={[{ v: cur.t, color: 'var(--fg-3)' }]} refArea={p.q > 0 ? [{ x1: p.qStart, x2: Math.min(p.T, p.qStart + p.qDays), color: 'var(--s7)' }] : undefined} />
          {p.q > 0 && <div className="mt-1 text-[13px] text-fg-3">Закрашенная полоса — период карантина (контакты −{pct(p.q, 0)}).</div>}
        </Panel>
        <Panel title="Фазовый портрет S–I" actions={<span className="text-[13px] text-fg-3">клик — новое I₀</span>}>
          <PhasePortrait view={{ x0: 0, x1: p.N, y0: 0, y1: Math.max(peak.I, peakBase.I) * 1.1 }} height={320} xLabel="S" yLabel="I"
            trajectories={[{ pts: base.map((r) => [r.S, r.I] as [number, number]), color: 'var(--fg-3)', width: 1.5 }, { pts: rows.map((r) => [r.S, r.I] as [number, number]) }]}
            headIndex={pb.idx} points={[{ x: p.N / p.R0, y: 0, label: 'S = N/R0 (пик)' }]}
            onPick={(_, y) => y > 0 && setParams({ I0: Math.max(1, Math.round(y / 10)) })} />
        </Panel>
      </div>
      <Panel title="Эффективное репродуктивное число R(t) = R0(t)·S/N">
        <LineChartBox data={rows} x="t" height={170} xLabel="дни" series={[{ key: 'Reff', name: 'R(t)' }]} refY={[{ v: 1, label: 'R = 1' }]} refX={[{ v: cur.t, color: 'var(--fg-3)' }]} />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'sir-seir',
  name: 'Эпидемия SIR / SEIR',
  category: 'dynamics',
  type: 'dynamic',
  View,
  order: 4,
  summary: 'Компартментная модель эпидемии: R0, пик заражений, коллективный иммунитет, эффект вакцинации и карантина.',
  paramsSchema: [
    { key: 'model', label: 'Модель', kind: 'select', default: 'SEIR', options: [{ value: 'SIR', label: 'SIR' }, { value: 'SEIR', label: 'SEIR (с инкубацией)' }] },
    { key: 'R0', label: 'R0 — базовое репродуктивное число', kind: 'number', min: 0.5, max: 10, step: 0.05, default: 2.5 },
    { key: 'D', label: 'Заразный период (дней)', kind: 'number', min: 1, max: 30, step: 0.5, default: 7 },
    { key: 'inc', label: 'Инкубационный период (дней)', kind: 'number', min: 0.5, max: 21, step: 0.5, default: 5, showIf: (p) => p.model === 'SEIR' },
    { key: 'vacc', label: 'Доля привитых до начала', kind: 'number', min: 0, max: 0.95, step: 0.01, default: 0 },
    { key: 'q', label: 'Карантин: снижение контактов', kind: 'number', min: 0, max: 0.9, step: 0.01, default: 0 },
    { key: 'qStart', label: 'Карантин: начало (день)', kind: 'number', min: 0, max: 300, step: 1, integer: true, default: 30 },
    { key: 'qDays', label: 'Карантин: длительность (дней)', kind: 'number', min: 1, max: 365, step: 1, integer: true, default: 60 },
    { key: 'N', label: 'Население N', kind: 'number', min: 1000, max: 100000000, default: 1000000, log: true, integer: true },
    { key: 'I0', label: 'Заражённых в начале', kind: 'number', min: 1, max: 10000, default: 10, integer: true, step: 1 },
    { key: 'T', label: 'Горизонт (дней)', kind: 'number', min: 30, max: 730, step: 10, integer: true, default: 250 },
  ],
  presets: [
    { name: 'Без мер', params: { model: 'SEIR', R0: 2.5, D: 7, inc: 5, vacc: 0, q: 0 } },
    { name: 'Карантин', params: { model: 'SEIR', R0: 2.5, D: 7, inc: 5, vacc: 0, q: 0.6, qStart: 30, qDays: 60 }, note: 'Карантин откладывает пик; после снятия возможна вторая волна' },
    { name: 'Вакцинация 50%', params: { model: 'SEIR', R0: 2.5, D: 7, inc: 5, vacc: 0.5, q: 0 }, note: 'Ниже порога 60%: эпидемия идёт, но намного слабее' },
    { name: 'Корь (R0 = 15)', params: { model: 'SEIR', R0: 10, D: 8, inc: 10, vacc: 0.85, q: 0 }, note: 'Нужна очень высокая доля привитых' },
  ],
  explanation: {
    what: 'Население делится на группы: восприимчивые $S$, латентные $E$ (заражены, но ещё не заразны), заразные $I$ и выбывшие $R$. Каждый заразный за день встречает людей, и доля $S/N$ из них заражается. Ключевой параметр — $R_0$: сколько людей заражает один больной в полностью восприимчивой популяции.\n\nЭпидемия растёт, пока $R_{\\text{eff}} = R_0 S/N > 1$. Пик заражённых наступает ровно когда $S = N/R_0$ — после этого каждый больной в среднем заражает меньше одного.',
    formulas: [
      { tex: '\\dot S = -\\beta\\frac{SI}{N},\\quad \\dot E = \\beta\\frac{SI}{N} - \\sigma E,\\quad \\dot I = \\sigma E - \\gamma I,\\quad \\dot R = \\gamma I' },
      { tex: 'R_0 = \\frac{\\beta}{\\gamma},\\qquad \\gamma = \\frac1{D},\\qquad \\sigma = \\frac1{T_{\\text{инк}}}' },
      { tex: 'p_{\\text{c}} = 1 - \\frac{1}{R_0}', caption: 'Порог коллективного иммунитета' },
      { tex: 's_\\infty = e^{-R_0(1-s_\\infty)}', caption: 'Уравнение финального размера (SIR)' },
    ],
    watch: 'Пунктир — сценарий без мер для сравнения. Карантин сдвигает и сплющивает пик, но если снять его, пока $S/N > 1/R_0$, придёт вторая волна. Вакцинация выше порога $1 - 1/R_0$ вообще не даёт эпидемии начаться. На фазовом портрете пик $I$ всегда приходится на $S = N/R_0$. SEIR растягивает эпидемию во времени по сравнению с SIR при том же $R_0$.',
    applications: 'Планирование здравоохранения (COVID-19, грипп, корь), расчёт целевого охвата вакцинацией, оценка эффекта карантинов, распространение слухов и вирусного маркетинга, компьютерные вирусы в сетях.',
  },
  preview(ctx, w, h, color, fg) {
    const rows = simulateEpidemic({ model: 'SIR', R0: 3, D: 7, inc: 5, N: 1, I0: 0.001, vacc: 0, q: 0, qStart: 0, qDays: 0, T: 120 }, false)
    for (const [k, c] of [['S', fg], ['I', color], ['R', fg]] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = k === 'I' ? 2.2 : 1.2; ctx.setLineDash(k === 'R' ? [3, 3] : []); ctx.beginPath()
      rows.forEach((r, i) => { const X = (r.t / 120) * w, Y = h - 4 - (r as any)[k] * (h - 8); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }); ctx.stroke()
    }
    ctx.setLineDash([])
  },
})
