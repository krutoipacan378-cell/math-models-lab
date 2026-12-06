import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { Button, CsvButton, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart, LineChartBox } from '../../components/charts'
import { CanvasPlot } from '../../components/CanvasCharts'
import { Steps } from '../../components/Formula'
import { makeRng } from '../../lib/rng'
import { nctPdf, nctSf, tInv, tPdf } from '../../lib/stats'
import { pValue, sampleT, type Alt } from './ttest.compute'
import { fmt, pct } from '../../lib/format'

type P = { mu0: number; mu: number; sigma: number; n: number; alpha: number; alt: string; seed: number; iterations: number }

function powerOf(n: number, p: P, alt: Alt) {
  const df = n - 1, delta = (p.mu - p.mu0) / (p.sigma / Math.sqrt(n))
  if (alt === 'greater') return nctSf(tInv(1 - p.alpha, df), df, delta)
  if (alt === 'less') return nctSf(tInv(1 - p.alpha, df), df, -delta)
  const c = tInv(1 - p.alpha / 2, df)
  return nctSf(c, df, delta) + nctSf(c, df, -delta)
}

function View({ params: p, setParam }: ViewProps<P>) {
  const alt = p.alt as Alt
  const df = p.n - 1
  const delta = (p.mu - p.mu0) / (p.sigma / Math.sqrt(p.n))
  const smp = useMemo(() => sampleT(makeRng(p.seed), p.n, p.mu, p.sigma, p.mu0), [p.seed, p.n, p.mu, p.sigma, p.mu0])
  const pv = pValue(smp.t, df, alt)
  const crit = alt === 'two' ? tInv(1 - p.alpha / 2, df) : tInv(1 - p.alpha, df)
  const inRej = (t: number) => (alt === 'two' ? Math.abs(t) > crit : alt === 'greater' ? t > crit : t < -crit)
  const power = powerOf(p.n, p, alt)
  const curve = useMemo(() => Array.from({ length: 60 }, (_, i) => { const n = Math.round(2 + (i / 59) ** 2 * 298); return { n, power: powerOf(n, p, alt) } }), [p.mu, p.mu0, p.sigma, p.alpha, alt])
  const sim = useSim('ttest', { n: p.n, mu: p.mu, sigma: p.sigma, mu0: p.mu0, alpha: p.alpha, alt, seed: p.seed }, p.iterations)
  const s = sim.snap
  const lo = Math.min(-4.5, delta - 4, smp.t - 0.5), hi = Math.max(4.5, delta + 4, smp.t + 0.5)
  const ymax = 0.45
  const tailP = (t: number) => (alt === 'two' ? Math.abs(t) >= Math.abs(smp.t) : alt === 'greater' ? t >= smp.t : t <= smp.t)
  const reject = pv < p.alpha
  return (
    <>
      <StatsCard items={[
        { label: 't-статистика', value: fmt(smp.t, 4), hint: `df = ${df}`, tone: 'accent' },
        { label: 'p-value', value: fmt(pv, 4), tone: reject ? 'good' : undefined, hint: reject ? `< α → отвергаем H₀` : `≥ α → не отвергаем H₀` },
        { label: 'Критическое t', value: (alt === 'two' ? '±' : alt === 'less' ? '−' : '') + fmt(crit, 4) },
        { label: 'Мощность 1 − β', value: pct(power, 1), hint: `β = ${pct(1 - power, 1)}` },
        { label: 'Размер эффекта d', value: fmt((p.mu - p.mu0) / p.sigma, 3), hint: 'Коэн: (μ − μ₀)/σ' },
      ]} />
      <Panel title="Распределения t при H₀ и при H₁" actions={<Button onClick={() => setParam('seed', p.seed + 1)}>🎲 Новая выборка</Button>}>
        <CanvasPlot view={{ x0: lo, x1: hi, y0: 0, y1: ymax }} height={320} xLabel="t" deps={[p, smp.t]}
          onPointer={(t) => [`t = ${fmt(t, 3)}`, `H₀: ${fmt(tPdf(t, df), 4)}`, `H₁: ${fmt(nctPdf(t, df, delta), 4)}`]}
          draw={(ctx, sc, pal) => {
            const N = 400, xs = Array.from({ length: N + 1 }, (_, i) => lo + ((hi - lo) * i) / N)
            const fill = (f: (t: number) => number, cond: (t: number) => boolean, color: string, alpha: number) => {
              ctx.fillStyle = color; ctx.globalAlpha = alpha
              for (let i = 0; i < N; i++) { const t = (xs[i] + xs[i + 1]) / 2; if (!cond(t)) continue; const y = f(t); ctx.fillRect(sc.sx(xs[i]), sc.sy(y), sc.sx(xs[i + 1]) - sc.sx(xs[i]) + 0.5, sc.sy(0) - sc.sy(y)) }
              ctx.globalAlpha = 1
            }
            const H0 = (t: number) => tPdf(t, df), H1 = (t: number) => nctPdf(t, df, delta)
            fill(H1, (t) => !inRej(t), pal.s[6], 0.22) // β — ошибка II рода
            fill(H0, inRej, pal.bad, 0.35) // α — ошибка I рода
            fill(H0, tailP, pal.s[2], 0.6) // p-value
            const line = (f: (t: number) => number, color: string, dash: number[]) => { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash(dash); ctx.beginPath(); xs.forEach((t, i) => (i ? ctx.lineTo(sc.sx(t), sc.sy(f(t))) : ctx.moveTo(sc.sx(t), sc.sy(f(t))))); ctx.stroke(); ctx.setLineDash([]) }
            line(H0, pal.fg, []); line(H1, pal.s[6], [6, 4])
            ctx.strokeStyle = pal.s[2]; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sc.sx(smp.t), sc.sy(0)); ctx.lineTo(sc.sx(smp.t), sc.sy(ymax)); ctx.stroke()
            ctx.fillStyle = pal.fg2; ctx.font = '11px sans-serif'; ctx.textAlign = 'left'; ctx.fillText('t набл.', sc.sx(smp.t) + 4, sc.sy(ymax) + 12)
          }} />
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-fg-2">
          <span>━ H₀: t ~ t({df})</span><span style={{ color: 'var(--s7)' }}>╍ H₁: нецентральное t, δ = {fmt(delta, 3)}</span>
          <span><span className="mr-1 inline-block h-2 w-3 opacity-60" style={{ background: 'var(--bad)' }} />α — ошибка I рода</span>
          <span><span className="mr-1 inline-block h-2 w-3 opacity-40" style={{ background: 'var(--s7)' }} />β — ошибка II рода</span>
          <span><span className="mr-1 inline-block h-2 w-3" style={{ background: 'var(--s3)' }} />p-value (площадь хвоста за t набл.)</span>
        </div>
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Мощность теста от размера выборки" actions={<CsvButton rows={() => curve} />}>
          <LineChartBox data={curve} x="n" height={240} xLabel="n" yDomain={[0, 1]} series={[{ key: 'power', name: 'мощность' }]} refY={[{ v: 0.8, label: '80%' }, { v: p.alpha, label: 'α', color: 'var(--bad)' }]} refX={[{ v: p.n, label: `n = ${p.n}`, color: 'var(--accent)' }]} xFmt={(v) => String(Math.round(v))} />
        </Panel>
        <Panel title="Пошаговый расчёт">
          <Steps steps={[
            { title: 'Гипотезы', tex: `H_0: \\mu = ${p.mu0},\\qquad H_1: \\mu ${alt === 'two' ? '\\ne' : alt === 'greater' ? '>' : '<'} ${p.mu0}` },
            { title: 'Выборка', text: `n = ${p.n} наблюдений из $\\mathcal N(${p.mu}, ${p.sigma}^2)$ (истинное среднее нам «неизвестно»): $\\bar x = ${fmt(smp.mean, 4)}$, $s = ${fmt(smp.sd, 4)}$.` },
            { title: 't-статистика', tex: `t = \\frac{\\bar x - \\mu_0}{s/\\sqrt n} = \\frac{${fmt(smp.mean, 4)} - ${p.mu0}}{${fmt(smp.sd, 4)}/\\sqrt{${p.n}}} = ${fmt(smp.t, 4)}` },
            { title: 'p-value', text: `Вероятность получить $t$ не менее экстремальное при верной $H_0$: площадь ${alt === 'two' ? 'двух хвостов' : 'хвоста'} t-распределения с ${df} степенями свободы = **${fmt(pv, 4)}**.` },
            { title: 'Решение', text: reject ? `p = ${fmt(pv, 4)} < α = ${p.alpha} → отвергаем $H_0$.${p.mu === p.mu0 ? ' Но $H_0$ на самом деле верна — это **ошибка I рода**.' : ''}` : `p = ${fmt(pv, 4)} ≥ α = ${p.alpha} → нет оснований отвергнуть $H_0$.${p.mu !== p.mu0 ? ' Но эффект на самом деле есть — это **ошибка II рода**.' : ''}` },
          ]} />
        </Panel>
      </div>
      <Panel title="Проверка симуляцией: доля отвергнутых H₀ в повторных экспериментах">
        <RunControls sim={sim} />
        <div className="mt-3 grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <StatsCard cols={1} items={[{ label: p.mu === p.mu0 ? 'Частота ошибки I рода' : 'Эмпирическая мощность', value: s ? pct(s.rate, 2) : '—', hint: `теория: ${pct(p.mu === p.mu0 ? p.alpha : power, 2)}`, tone: 'accent' }]} />
          <ConvergenceChart history={s?.history ?? []} exact={p.mu === p.mu0 ? p.alpha : power} label="доля отвержений" height={180} />
        </div>
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 't-test',
  name: 'Проверка гипотез: t-тест',
  category: 'stats',
  type: 'analytic',
  View,
  order: 3,
  summary: 'p-value как площадь хвоста, ошибки I и II рода на одном графике и мощность теста в зависимости от размера выборки.',
  paramsSchema: [
    { key: 'mu0', label: 'μ₀ — значение по H₀', kind: 'number', min: -10, max: 10, step: 0.1, default: 0 },
    { key: 'mu', label: 'μ — истинное среднее', kind: 'number', min: -10, max: 10, step: 0.05, default: 0.5 },
    { key: 'sigma', label: 'σ — разброс', kind: 'number', min: 0.1, max: 10, step: 0.1, default: 1 },
    { key: 'n', label: 'n — размер выборки', kind: 'number', min: 2, max: 300, step: 1, integer: true, default: 20 },
    { key: 'alpha', label: 'α — уровень значимости', kind: 'number', min: 0.001, max: 0.2, step: 0.001, default: 0.05 },
    { key: 'alt', label: 'Альтернатива', kind: 'select', default: 'two', options: [{ value: 'two', label: 'Двусторонняя μ ≠ μ₀' }, { value: 'greater', label: 'Правосторонняя μ > μ₀' }, { value: 'less', label: 'Левосторонняя μ < μ₀' }] },
    { key: 'seed', label: 'Seed выборки', kind: 'number', min: 1, max: 9999, default: 1, integer: true, step: 1 },
    { key: 'iterations', label: 'Экспериментов (симуляция)', kind: 'number', min: 1000, max: 1000000, default: 20000, log: true, integer: true },
  ],
  presets: [
    { name: 'Средний эффект', params: { mu0: 0, mu: 0.5, sigma: 1, n: 20, alpha: 0.05, alt: 'two' } },
    { name: 'H₀ верна', params: { mu0: 0, mu: 0, sigma: 1, n: 20, alpha: 0.05, alt: 'two' }, note: 'Отвергаем в 5% случаев — это и есть α' },
    { name: 'Малая выборка', params: { mu0: 0, mu: 0.3, sigma: 1, n: 10, alpha: 0.05, alt: 'two' }, note: 'Мощность ~10%: эффект почти всегда пропускается' },
  ],
  explanation: {
    what: 't-тест проверяет, отличается ли среднее от $\\mu_0$, когда $\\sigma$ неизвестна. Статистика $t$ показывает, на сколько стандартных ошибок выборочное среднее отклонилось от гипотезы. При верной $H_0$ она имеет распределение Стьюдента с $n-1$ степенями свободы.\n\n**p-value** — площадь хвоста за наблюдённым $t$: насколько удивительны данные, если $H_0$ верна. Это **не** вероятность того, что $H_0$ верна. **Ошибка I рода** — отвергнуть верную $H_0$ (вероятность $\\alpha$). **Ошибка II рода** — пропустить реальный эффект (вероятность $\\beta$). Мощность $1-\\beta$ растёт с $n$ и размером эффекта.',
    formulas: [
      { tex: 't = \\frac{\\bar x - \\mu_0}{s/\\sqrt n} \\sim t_{n-1}\;\\text{ при } H_0' },
      { tex: 'p = P_{H_0}(|T| \\ge |t_{\\text{набл}}|)' },
      { tex: 'T \\sim t_{n-1}(\\delta),\\quad \\delta = \\frac{\\mu - \\mu_0}{\\sigma/\\sqrt n}\;\\text{ при } H_1', caption: 'Нецентральное t-распределение' },
      { tex: '1-\\beta = P_{H_1}(|T| > t_{1-\\alpha/2,\\,n-1})' },
    ],
    watch: 'Красная площадь — α (фиксирована нами), фиолетовая — β: часть альтернативного распределения, попавшая в зону «не отвергаем». Увеличьте n: кривая H₁ уезжает вправо, β сжимается. Уменьшите α — критические линии раздвигаются, и β растёт: ошибки I и II рода — компромисс. Жмите «Новая выборка» — p-value скачет даже при одном и том же эффекте.',
    applications: 'A/B-тесты в продуктах, клинические испытания (расчёт размера выборки для мощности 80%), контроль качества производства, научные эксперименты; понимание p-hacking и кризиса воспроизводимости.',
  },
  preview(ctx, w, h, color, fg) {
    const f = (x: number, m: number) => Math.exp(-((x - m) ** 2) / 2)
    for (let i = 0; i < w; i++) { const x = -4 + (i / w) * 9; if (x > 1.96) { ctx.fillStyle = color; ctx.globalAlpha = 0.6; ctx.fillRect(i, h - 6 - f(x, 0) * (h - 14), 1, f(x, 0) * (h - 14)) } }
    ctx.globalAlpha = 1
    for (const [m, c] of [[0, fg], [2.2, color]] as const) { ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.beginPath(); for (let i = 0; i <= w; i += 2) { const x = -4 + (i / w) * 9; i ? ctx.lineTo(i, h - 6 - f(x, m) * (h - 14)) : ctx.moveTo(i, h - 6 - f(x, m) * (h - 14)) } ctx.stroke() }
  },
})
