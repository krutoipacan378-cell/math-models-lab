import { useMemo, useRef, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useTask } from '../../hooks/useWorker'
import { drawAxes, makeScale, useCanvas } from '../../hooks/useCanvas'
import { usePalette } from '../../hooks/useTheme'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { Button, CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { CanvasPlot } from '../../components/CanvasCharts'
import { fmt } from '../../lib/format'

type P = { rmin: number; rmax: number; xmin: number; xmax: number; r: number; x0: number; steps: number }

function hexToRgb(c: string): [number, number, number] {
  const m = c.trim().match(/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [80, 150, 240]
}

function Bifurcation({ p, setParams }: { p: P; setParams: (x: Partial<P>) => void }) {
  const pal = usePalette()
  const [w, setW] = useState(900)
  const H = 420
  const pad = { l: 44, r: 12, t: 10, b: 28 }
  const cols = Math.max(200, Math.round(w - pad.l - pad.r)), rows = H - pad.t - pad.b
  const { result, busy } = useTask<any>('logmap.bif', { r0: p.rmin, r1: p.rmax, x0: p.xmin, x1: p.xmax, cols, rows, transient: 600, iters: 600 }, { debounce: 80 })
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [sel, setSel] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const view = { x0: p.rmin, x1: p.rmax, y0: p.xmin, y1: p.xmax }
  const { ref, size } = useCanvas((ctx, cw, ch) => {
    if (Math.abs(cw - w) > 2) setW(cw)
    ctx.clearRect(0, 0, cw, ch)
    const s = drawAxes(ctx, view, cw, ch, pal, { xLabel: 'r', yLabel: 'x', pad })
    if (result && result.cols === cols) {
      const img = ctx.createImageData(result.cols, result.rows)
      let mx = 1
      for (let i = 0; i < result.dens.length; i++) if (result.dens[i] > mx) mx = result.dens[i]
      const [R, G, B] = hexToRgb(pal.accent)
      const lm = Math.log(1 + mx)
      for (let i = 0; i < result.dens.length; i++) {
        const c = result.dens[i]
        if (!c) continue
        const a = Math.min(1, 0.25 + Math.log(1 + c) / lm)
        img.data[i * 4] = R; img.data[i * 4 + 1] = G; img.data[i * 4 + 2] = B; img.data[i * 4 + 3] = a * 255
      }
      const off = document.createElement('canvas'); off.width = result.cols; off.height = result.rows
      off.getContext('2d')!.putImageData(img, 0, 0)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(off, s.pad.l, s.pad.t, s.iw, s.ih)
    }
    // выбранное r
    if (p.r >= p.rmin && p.r <= p.rmax) { ctx.strokeStyle = pal.s[1]; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(s.sx(p.r), s.pad.t); ctx.lineTo(s.sx(p.r), s.pad.t + s.ih); ctx.stroke(); ctx.setLineDash([]) }
    if (sel) { ctx.strokeStyle = pal.fg; ctx.fillStyle = pal.fg; ctx.globalAlpha = 0.12; ctx.fillRect(sel.x0, sel.y0, sel.x1 - sel.x0, sel.y1 - sel.y0); ctx.globalAlpha = 1; ctx.strokeRect(sel.x0, sel.y0, sel.x1 - sel.x0, sel.y1 - sel.y0) }
  }, [result, pal, sel, p.r, p.rmin, p.rmax, p.xmin, p.xmax])
  const sc = () => makeScale(view, size.w, size.h, pad)
  const pos = (e: React.MouseEvent) => { const r = (e.target as HTMLCanvasElement).getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  return (
    <div className="relative">
      {busy && <div className="absolute right-3 top-2 z-10 text-[13px] text-fg-3">считаю…</div>}
      <canvas ref={ref} className="w-full cursor-crosshair select-none" style={{ height: H }}
        onMouseDown={(e) => { drag.current = pos(e) }}
        onMouseMove={(e) => { if (!drag.current) return; const q = pos(e); setSel({ x0: Math.min(drag.current.x, q.x), y0: Math.min(drag.current.y, q.y), x1: Math.max(drag.current.x, q.x), y1: Math.max(drag.current.y, q.y) }) }}
        onMouseUp={(e) => {
          const st = drag.current; drag.current = null
          const q = pos(e); setSel(null)
          if (!st) return
          const s = sc()
          if (Math.abs(q.x - st.x) < 6 && Math.abs(q.y - st.y) < 6) { setParams({ r: +s.ix(q.x).toFixed(4) }); return }
          const ra = s.ix(Math.min(st.x, q.x)), rb = s.ix(Math.max(st.x, q.x)), xa = s.iy(Math.max(st.y, q.y)), xb = s.iy(Math.min(st.y, q.y))
          setParams({ rmin: +Math.max(0, ra).toFixed(6), rmax: +Math.min(4, rb).toFixed(6), xmin: +Math.max(0, xa).toFixed(6), xmax: +Math.min(1, xb).toFixed(6) })
        }}
        onMouseLeave={() => { drag.current = null; setSel(null) }}
        onDoubleClick={() => setParams({ rmin: 2.5, rmax: 4, xmin: 0, xmax: 1 })} />
      <div className="mt-1 text-[13px] text-fg-3">Выделите область мышью — приближение. Клик — выбрать r для паутинной диаграммы. Двойной клик — сброс масштаба.</div>
      <div className="mt-3"><div className="mb-1 text-[13px] text-fg-3">Показатель Ляпунова λ(r): λ &gt; 0 — хаос, λ &lt; 0 — устойчивый цикл</div>
        <LineChartBox data={result?.lyap ?? []} x="r" height={170} series={[{ key: 'lambda', name: 'λ(r)', width: 1.2 }]} refY={[{ v: 0 }]} xDomain={[p.rmin, p.rmax]} />
      </div>
    </div>
  )
}

function View({ params: p, setParams }: ViewProps<P>) {
  const pts = useTask<any>('logmap.points', {}, { debounce: 0 })
  const orbit = useMemo(() => { const o = [p.x0]; for (let i = 0; i < p.steps; i++) o.push(p.r * o[i] * (1 - o[i])); return o }, [p.r, p.x0, p.steps])
  const pb = usePlayback(orbit.length, { autoplay: true })
  const lyap = useMemo(() => { let x = 0.4, s = 0; for (let i = 0; i < 1000; i++) x = p.r * x * (1 - x); for (let i = 0; i < 20000; i++) { x = p.r * x * (1 - x); s += Math.log(Math.abs(p.r * (1 - 2 * x)) + 1e-300) } return s / 20000 }, [p.r])
  const fixed = p.r > 1 ? 1 - 1 / p.r : 0
  const k = pb.idx
  const rp = pts.result?.points as number[] | undefined
  return (
    <>
      <StatsCard items={[
        { label: 'Первая бифуркация r₁', value: rp ? fmt(rp[0], 5) : 'считаю…', hint: 'теория: 3 (|f′(x*)| = |2 − r| = 1)', tone: 'accent' },
        { label: 'r₂ (2 → 4)', value: rp ? fmt(rp[1], 5) : '…', hint: 'теория: 1 + √6 ≈ 3.44949' },
        { label: 'r₃, r₄', value: rp ? `${fmt(rp[2], 4)}, ${fmt(rp[3], 4)}` : '…' },
        { label: 'δ Фейгенбаума (оценка)', value: pts.result ? fmt(pts.result.delta[1], 3) : '…', hint: 'предел 4.6692…' },
        { label: `λ при r = ${p.r}`, value: fmt(lyap, 4), hint: lyap > 0.001 ? 'хаос' : 'регулярная динамика' },
      ]} />
      <Panel title="Бифуркационная диаграмма" actions={<>
        <Button onClick={() => setParams({ rmin: 2.5, rmax: 4, xmin: 0, xmax: 1 })}>Весь диапазон</Button>
        <CsvButton rows={() => orbit.map((x, n) => ({ n, x }))} label="CSV орбиты" />
      </>}>
        <Bifurcation p={p} setParams={setParams} />
      </Panel>
      <Panel><PlaybackBar pb={pb} n={orbit.length} label={`n = ${k}, x = ${fmt(orbit[k], 4)}`} /></Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={`Паутинная диаграмма, r = ${p.r}`}>
          <CanvasPlot view={{ x0: 0, x1: 1, y0: 0, y1: 1 }} height={320} xLabel="xₙ" yLabel="xₙ₊₁" deps={[p.r, k, orbit]}
            draw={(ctx, s, pal) => {
              ctx.strokeStyle = pal.fg3; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(s.sx(0), s.sy(0)); ctx.lineTo(s.sx(1), s.sy(1)); ctx.stroke()
              ctx.strokeStyle = pal.fg; ctx.lineWidth = 2; ctx.beginPath()
              for (let i = 0; i <= 200; i++) { const x = i / 200; i ? ctx.lineTo(s.sx(x), s.sy(p.r * x * (1 - x))) : ctx.moveTo(s.sx(x), s.sy(0)) }
              ctx.stroke()
              ctx.strokeStyle = pal.s[1]; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(s.sx(orbit[0]), s.sy(0))
              for (let i = 0; i < k; i++) { ctx.lineTo(s.sx(orbit[i]), s.sy(orbit[i + 1])); ctx.lineTo(s.sx(orbit[i + 1]), s.sy(orbit[i + 1])) }
              ctx.stroke()
              if (p.r > 1) { ctx.fillStyle = pal.s[0]; ctx.beginPath(); ctx.arc(s.sx(fixed), s.sy(fixed), 4, 0, 7); ctx.fill() }
            }} />
        </Panel>
        <Panel title="Временной ряд xₙ">
          <LineChartBox data={orbit.slice(0, k + 1).map((x, n) => ({ n, x }))} x="n" height={320} xDomain={[0, p.steps]} yDomain={[0, 1]} series={[{ key: 'x', name: 'xₙ', dot: p.steps <= 80, width: 1.5 }]} refY={p.r > 1 ? [{ v: fixed, label: 'x* = 1 − 1/r' }] : []} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'logistic-map',
  name: 'Логистическое отображение',
  category: 'dynamics',
  type: 'dynamic',
  View,
  order: 1,
  summary: 'xₙ₊₁ = r·xₙ(1 − xₙ): одна строчка — и весь путь от устойчивости через удвоение периода к хаосу. Бифуркационная диаграмма с зумом.',
  paramsSchema: [
    { key: 'r', label: 'r для паутины', kind: 'number', min: 0, max: 4, step: 0.001, default: 3.2 },
    { key: 'x0', label: 'x₀', kind: 'number', min: 0.001, max: 0.999, step: 0.001, default: 0.2 },
    { key: 'steps', label: 'Шагов анимации', kind: 'number', min: 10, max: 300, step: 1, integer: true, default: 60 },
    { key: 'rmin', label: 'r: от', kind: 'number', min: 0, max: 4, step: 0.001, default: 2.5 },
    { key: 'rmax', label: 'r: до', kind: 'number', min: 0, max: 4, step: 0.001, default: 4 },
    { key: 'xmin', label: 'x: от', kind: 'number', min: 0, max: 1, step: 0.001, default: 0 },
    { key: 'xmax', label: 'x: до', kind: 'number', min: 0, max: 1, step: 0.001, default: 1 },
  ],
  presets: [
    { name: 'Устойчивость', params: { r: 2.8, x0: 0.2, steps: 40, rmin: 2.5, rmax: 4, xmin: 0, xmax: 1 }, note: 'Сходимость к неподвижной точке' },
    { name: 'Цикл', params: { r: 3.5, x0: 0.2, steps: 60, rmin: 2.9, rmax: 3.6, xmin: 0.3, xmax: 0.95 }, note: 'Цикл периода 4, каскад удвоений' },
    { name: 'Хаос', params: { r: 3.9, x0: 0.2, steps: 150, rmin: 3.5, rmax: 4, xmin: 0, xmax: 1 } },
    { name: 'Окно периода 3', params: { r: 3.835, x0: 0.2, steps: 80, rmin: 3.82, rmax: 3.86, xmin: 0.13, xmax: 0.97 }, note: '«Период 3 влечёт хаос» (Ли–Йорк)' },
  ],
  explanation: {
    what: 'Модель численности популяции в дискретном времени: рост пропорционален $x$, а конкуренция — $x^2$. При $r<3$ всё сходится к равновесию $x^* = 1 - 1/r$. При $r=3$ производная в неподвижной точке достигает $-1$, равновесие теряет устойчивость и рождается цикл периода 2. Дальше удвоения идут всё чаще и при $r_\\infty \\approx 3.5699$ начинается хаос.\n\nРасстояния между бифуркациями сжимаются с универсальной константой Фейгенбаума $\\delta \\approx 4.669$ — она одинакова для огромного класса систем.',
    formulas: [
      { tex: 'x_{n+1} = r\\,x_n(1-x_n)' },
      { tex: 'x^* = 1 - \\tfrac1r,\\quad f\'(x^*) = 2 - r\\; \\Rightarrow\\; |f\'(x^*)| < 1 \\iff 1 < r < 3', caption: 'Устойчивость неподвижной точки' },
      { tex: '\\lambda = \\lim_{n\\to\\infty}\\frac1n\\sum_{i=0}^{n-1}\\ln\\left|r(1-2x_i)\\right|', caption: 'Показатель Ляпунова' },
      { tex: '\\delta = \\lim_{k\\to\\infty}\\frac{r_k - r_{k-1}}{r_{k+1}-r_k} = 4.6692\\ldots' },
    ],
    watch: 'На диаграмме видно «вилку» при $r=3$, затем 4, 8, … ветвей. В хаотической области появляются белые окна — например окно периода 3 около $r\\approx3.83$; приблизьте его и увидите копию всей диаграммы. Показатель Ляпунова касается нуля в каждой точке бифуркации и положителен в хаосе. Карточки сверху находят точки бифуркаций численно (бисекцией по периоду орбиты).',
    applications: 'Динамика популяций насекомых и рыб, простейшая модель турбулентности и перехода к хаосу, генераторы псевдослучайных чисел и хаотическая криптография, экономические модели с запаздыванием («паутинная» модель рынка).',
  },
  preview(ctx, w, h, color) {
    ctx.fillStyle = color
    for (let c = 0; c < w; c += 1) {
      const r = 2.8 + (c / w) * 1.2
      let x = 0.5
      for (let i = 0; i < 200; i++) x = r * x * (1 - x)
      for (let i = 0; i < 60; i++) { x = r * x * (1 - x); ctx.globalAlpha = 0.35; ctx.fillRect(c, h - 4 - x * (h - 8), 1, 1) }
    }
    ctx.globalAlpha = 1
  },
})
