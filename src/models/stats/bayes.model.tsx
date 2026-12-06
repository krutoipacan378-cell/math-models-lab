import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { Button, CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { CanvasPlot } from '../../components/CanvasCharts'
import { makeRng } from '../../lib/rng'
import { betaInc, betaInv, betaPdf } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = { a: number; b: number; pTrue: number; N: number; cred: number; seed: number }

function View({ params: p, setParam }: ViewProps<P>) {
  const flips = useMemo(() => { const r = makeRng(p.seed); return Array.from({ length: p.N }, () => (r() < p.pTrue ? 1 : 0)) }, [p.seed, p.N, p.pTrue])
  const cum = useMemo(() => { const c = [0]; flips.forEach((f, i) => c.push(c[i] + f)); return c }, [flips])
  const pb = usePlayback(p.N + 1, { autoplay: false, start: 0 })
  const k = pb.idx
  const h = cum[k], t = k - h
  const A = p.a + h, B = p.b + t
  const al = (1 - p.cred) / 2
  const lo = betaInv(al, A, B), hi = betaInv(1 - al, A, B)
  const map = A > 1 && B > 1 ? (A - 1) / (A + B - 2) : A >= B ? 1 : 0
  const traj = useMemo(() => {
    const out: any[] = []
    const step = Math.max(1, Math.floor(p.N / 400))
    for (let i = 0; i <= p.N; i += step) { const a = p.a + cum[i], b = p.b + i - cum[i]; out.push({ n: i, mean: a / (a + b), lo: betaInv(al, a, b), hi: betaInv(1 - al, a, b), freq: i ? cum[i] / i : undefined }) }
    return out
  }, [cum, p.a, p.b, p.N, al])
  const ghosts = [Math.floor(k / 8), Math.floor(k / 4), Math.floor(k / 2)].filter((g, i, arr) => g > 0 && g < k && arr.indexOf(g) === i)
  const ymax = Math.min(60, Math.max(4, ...Array.from({ length: 199 }, (_, i) => betaPdf((i + 0.5) / 199, A, B))) * 1.1)
  return (
    <>
      <Panel>
        <PlaybackBar pb={pb} n={p.N + 1} label={`бросков: ${k}`} />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {[1, 10, 100].map((d) => <Button key={d} onClick={() => { pb.pause(); pb.setIdx(Math.min(p.N, k + d)) }}>+{d} {d === 1 ? 'бросок' : 'бросков'}</Button>)}
          <Button onClick={() => { pb.pause(); pb.setIdx(0) }}>⟲ к априорному</Button>
          <Button onClick={() => { setParam('seed', p.seed + 1); pb.setIdx(0) }}>🎲 Новая монета (seed)</Button>
          <span className="num ml-2 overflow-hidden text-[13px] tracking-wider text-fg-2">{flips.slice(Math.max(0, k - 30), k).map((f) => (f ? 'О' : 'Р')).join('')}{k > 0 ? '' : '—'}</span>
        </div>
      </Panel>
      <StatsCard items={[
        { label: 'Орлов / решек', value: `${h} / ${t}`, hint: k ? `частота ${pct(h / k, 1)}` : undefined },
        { label: 'Апостериорное', value: `Beta(${fmt(A, 3)}, ${fmt(B, 3)})`, tone: 'accent' },
        { label: 'Среднее E[p | данные]', value: fmt(A / (A + B), 4), hint: `MAP = ${fmt(map, 4)}` },
        { label: `Достоверный интервал ${Math.round(p.cred * 100)}%`, value: `${fmt(lo, 3)} … ${fmt(hi, 3)}`, hint: `ширина ${fmt(hi - lo, 3)}` },
        { label: 'P(p > 0.5 | данные)', value: pct(1 - betaInc(0.5, A, B), 1) },
        { label: 'Истинное p (скрыто от модели)', value: fmt(p.pTrue, 3), tone: p.pTrue >= lo && p.pTrue <= hi ? 'good' : 'bad', hint: p.pTrue >= lo && p.pTrue <= hi ? 'внутри интервала' : 'вне интервала' },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title="Априорное → апостериорное распределение p">
          <CanvasPlot view={{ x0: 0, x1: 1, y0: 0, y1: ymax }} height={320} xLabel="p — вероятность орла" deps={[A, B, k, p.a, p.b, p.pTrue, lo, hi]}
            onPointer={(x) => [`p = ${fmt(x, 3)}`, `плотность ${fmt(betaPdf(x, A, B), 3)}`]}
            draw={(ctx, sc, pal) => {
              const curve = (a: number, b: number, color: string, width: number, dash: number[] = [], alpha = 1) => {
                ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.globalAlpha = alpha; ctx.beginPath()
                for (let i = 1; i < 400; i++) { const x = i / 400, y = Math.min(ymax * 2, betaPdf(x, a, b)); i > 1 ? ctx.lineTo(sc.sx(x), sc.sy(y)) : ctx.moveTo(sc.sx(x), sc.sy(y)) }
                ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1
              }
              ctx.fillStyle = pal.s[0]; ctx.globalAlpha = 0.18; ctx.beginPath(); ctx.moveTo(sc.sx(lo), sc.sy(0))
              for (let i = 0; i <= 200; i++) { const x = lo + ((hi - lo) * i) / 200; ctx.lineTo(sc.sx(x), sc.sy(Math.min(ymax * 2, betaPdf(x, A, B)))) }
              ctx.lineTo(sc.sx(hi), sc.sy(0)); ctx.fill(); ctx.globalAlpha = 1
              curve(p.a, p.b, pal.fg3, 1.5, [5, 4])
              ghosts.forEach((g, i) => curve(p.a + cum[g], p.b + g - cum[g], pal.s[0], 1, [], 0.2 + 0.15 * i))
              curve(A, B, pal.s[0], 2.5)
              ctx.strokeStyle = pal.s[1]; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sc.sx(p.pTrue), sc.sy(0)); ctx.lineTo(sc.sx(p.pTrue), sc.sy(ymax)); ctx.stroke()
            }} />
          <div className="mt-1 flex flex-wrap gap-x-4 text-[11px] text-fg-2"><span className="text-fg-3">╍ априорное Beta({p.a}, {p.b})</span><span style={{ color: 'var(--s1)' }}>━ апостериорное (бледные — раньше)</span><span style={{ color: 'var(--s2)' }}>│ истинное p</span></div>
        </Panel>
        <Panel title="Оценка p по мере накопления данных" actions={<CsvButton rows={() => traj.map((r) => ({ flips: r.n, posterior_mean: r.mean, cred_low: r.lo, cred_high: r.hi, frequency: r.freq ?? '' }))} />}>
          <LineChartBox data={traj.filter((r) => r.n <= Math.max(k, 1))} x="n" height={296} xLabel="бросков" yDomain={[0, 1]} xDomain={[0, p.N]}
            series={[{ key: 'mean', name: 'апост. среднее' }, { key: 'lo', name: 'граница интервала', dash: true, color: 'var(--s1)', width: 1 }, { key: 'hi', name: 'граница', dash: true, color: 'var(--s1)', width: 1 }, { key: 'freq', name: 'частота орлов', color: 'var(--fg-3)', width: 1 }]}
            refY={[{ v: p.pTrue, label: 'истинное p', color: 'var(--s2)' }]} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'bayes-coin',
  name: 'Байесовское обновление: монетка',
  category: 'stats',
  type: 'stochastic',
  View,
  order: 5,
  summary: 'Монета с неизвестной вероятностью орла. Бета-распределение обновляется после каждого броска — видно, как данные побеждают априорные убеждения.',
  paramsSchema: [
    { key: 'a', label: 'α априорного Beta', kind: 'number', min: 0.1, max: 100, step: 0.1, default: 1 },
    { key: 'b', label: 'β априорного Beta', kind: 'number', min: 0.1, max: 100, step: 0.1, default: 1 },
    { key: 'pTrue', label: 'Истинная вероятность орла', kind: 'number', min: 0.01, max: 0.99, step: 0.01, default: 0.7 },
    { key: 'N', label: 'Всего бросков', kind: 'number', min: 10, max: 5000, step: 10, integer: true, default: 500 },
    { key: 'cred', label: 'Уровень достоверного интервала', kind: 'number', min: 0.5, max: 0.99, step: 0.01, default: 0.95 },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 3, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Без предубеждений', params: { a: 1, b: 1, pTrue: 0.7 }, note: 'Равномерное априорное Beta(1, 1)' },
    { name: 'Уверен, что честная', params: { a: 50, b: 50, pTrue: 0.7 }, note: 'Сильное априорное убеждение требует много данных' },
    { name: 'Скептик Джеффриса', params: { a: 0.5, b: 0.5, pTrue: 0.15 } },
  ],
  explanation: {
    what: 'Байесовский подход описывает незнание о параметре распределением. Бета-распределение — **сопряжённое** априорное для монеты: после $h$ орлов и $t$ решек $\\text{Beta}(\\alpha, \\beta)$ превращается в $\\text{Beta}(\\alpha + h, \\beta + t)$. Параметры $\\alpha, \\beta$ можно читать как «воображаемые» орлы и решки, которые мы видели до эксперимента.\n\nС ростом данных апостериорное распределение сужается вокруг истинного $p$ (ширина ~ $1/\\sqrt n$), и влияние априорного исчезает.',
    formulas: [
      { tex: 'p(\\theta \\mid D) = \\frac{p(D\\mid\\theta)\\,p(\\theta)}{p(D)} \\propto \\theta^{h}(1-\\theta)^{t}\\cdot\\theta^{\\alpha-1}(1-\\theta)^{\\beta-1}' },
      { tex: '\\theta \\mid D \\sim \\text{Beta}(\\alpha + h,\; \\beta + t)' },
      { tex: '\\mathbb E[\\theta\\mid D] = \\frac{\\alpha + h}{\\alpha+\\beta+n},\\qquad \\text{MAP} = \\frac{\\alpha + h - 1}{\\alpha + \\beta + n - 2}' },
    ],
    watch: 'Жмите «+1 бросок» и следите, как каждое наблюдение сдвигает кривую. Бледные кривые — прошлые состояния: распределение сужается. С пресетом «Уверен, что честная» апостериорное долго держится у 0.5 — сильное убеждение требует сильных доказательств. Справа апостериорное среднее сглаживает скачки наивной частоты в начале.',
    applications: 'Байесовские A/B-тесты (вероятность, что вариант B лучше), многорукие бандиты и Thompson sampling в рекомендациях и рекламе, оценка CTR и конверсий при малых данных, медицинская диагностика, машинное обучение с неопределённостью.',
  },
  preview(ctx, w, h, color, fg) {
    const curves: [number, number, string, number][] = [[1, 1, fg, 1], [4, 2, color, 0.4], [14, 6, color, 0.7], [70, 30, color, 1]]
    for (const [a, b, c, al] of curves) {
      ctx.strokeStyle = c; ctx.globalAlpha = al; ctx.lineWidth = 2; ctx.beginPath()
      for (let i = 1; i < 100; i++) { const x = i / 100, y = betaPdf(x, a, b); i > 1 ? ctx.lineTo(x * w, h - 4 - (y / 9) * (h - 8)) : ctx.moveTo(x * w, h - 4 - (y / 9) * (h - 8)) }
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  },
})
