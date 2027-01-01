import { FONT } from '../../lib/font'
import { useMemo, useRef, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { rk4, rk4Step } from '../../lib/ode'
import { useCanvas } from '../../hooks/useCanvas'
import { usePalette } from '../../hooks/useTheme'
import { usePlayback } from '../../hooks/usePlayback'
import { PlaybackBar } from '../../components/PlaybackBar'
import { CsvButton, Legend, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { fmt } from '../../lib/format'

type P = { sigma: number; rho: number; beta: number; eps: number; T: number; x0: number; y0: number; z0: number }

export function lorenz(p: P) {
  const f = (_t: number, [x, y, z]: number[]) => [p.sigma * (y - x), x * (p.rho - z) - y, x * y - p.beta * z]
  const h = 0.005
  const a = rk4(f, [p.x0, p.y0, p.z0], 0, p.T, h)
  const b = rk4(f, [p.x0 + p.eps, p.y0, p.z0], 0, p.T, h)
  return { t: a.t, a: a.y, b: b.y }
}

/** Старший показатель Ляпунова методом Бенеттина (перенормировка возмущения). */
export function lyapunovBenettin(p: P, Ttot = 200, h = 0.005, renorm = 0.5) {
  const f = (_t: number, [x, y, z]: number[]) => [p.sigma * (y - x), x * (p.rho - z) - y, x * y - p.beta * z]
  let a = [p.x0, p.y0, p.z0]
  for (let i = 0; i < 2000; i++) a = rk4Step(f, 0, a, h) // выход на аттрактор
  const d0 = 1e-8
  let b = [a[0] + d0, a[1], a[2]], sum = 0, t = 0
  const per = Math.round(renorm / h)
  while (t < Ttot) {
    for (let i = 0; i < per; i++) { a = rk4Step(f, 0, a, h); b = rk4Step(f, 0, b, h) }
    t += per * h
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    sum += Math.log(d / d0)
    b = a.map((v, i) => v + ((b[i] - v) * d0) / d)
  }
  return sum / t
}

function Lorenz3D({ a, b, idx }: { a: number[][]; b: number[][]; idx: number }) {
  const pal = usePalette()
  const [rot, setRot] = useState({ yaw: 0.6, pitch: 0.35 })
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null)
  const { ref } = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const cy = Math.cos(rot.yaw), sy = Math.sin(rot.yaw), cp = Math.cos(rot.pitch), sp = Math.sin(rot.pitch)
    // центр аттрактора ~ (0, 0, ρ-1)
    let zc = 0; for (let i = 0; i < a.length; i += 10) zc += a[i][2]; zc /= Math.ceil(a.length / 10)
    const scale = Math.min(w, h) / 62
    const proj = (p: number[]) => {
      const x = p[0], y = p[1], z = p[2] - zc
      const x1 = cy * x - sy * y, y1 = sy * x + cy * y
      const y2 = cp * y1 - sp * z, z2 = sp * y1 + cp * z
      return [w / 2 + x1 * scale, h / 2 - z2 * scale, y2] as const
    }
    // оси
    ctx.lineWidth = 1; ctx.font = '13px ' + FONT
    const axes: [number[], string][] = [[[15, 0, zc], 'x'], [[0, 15, zc], 'y'], [[0, 0, zc + 15], 'z']]
    for (const [v, lab] of axes) {
      const o = proj([0, 0, zc]), e = proj(v)
      ctx.strokeStyle = pal.fg3; ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(e[0], e[1]); ctx.stroke()
      ctx.fillStyle = pal.fg3; ctx.fillText(lab, e[0] + 3, e[1] - 3)
    }
    const draw = (tr: number[][], color: string) => {
      const n = Math.min(idx + 1, tr.length)
      ctx.strokeStyle = color; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.85; ctx.beginPath()
      for (let i = 0; i < n; i++) { const q = proj(tr[i]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]) }
      ctx.stroke(); ctx.globalAlpha = 1
      const q = proj(tr[n - 1])
      ctx.fillStyle = color; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, 7); ctx.fill(); ctx.stroke()
    }
    draw(a, pal.s[0]); draw(b, pal.s[1])
  }, [a, b, idx, rot, pal])
  return (
    <canvas ref={ref} className="h-[420px] w-full cursor-grab active:cursor-grabbing"
      onMouseDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, ...rot } }}
      onMouseMove={(e) => { const d = drag.current; if (!d) return; setRot({ yaw: d.yaw + (e.clientX - d.x) * 0.01, pitch: Math.max(-1.5, Math.min(1.5, d.pitch + (e.clientY - d.y) * 0.01)) }) }}
      onMouseUp={() => (drag.current = null)} onMouseLeave={() => (drag.current = null)} />
  )
}

function View({ params: p }: ViewProps<P>) {
  const sol = useMemo(() => lorenz(p), [p])
  const pb = usePlayback(sol.t.length, { autoplay: true })
  const stride = Math.max(1, Math.floor(sol.t.length / 1200))
  const dist = useMemo(() => {
    const rows: { t: number; d: number; x1: number; x2: number }[] = []
    for (let i = 0; i < sol.t.length; i += stride) { const a = sol.a[i], b = sol.b[i]; rows.push({ t: sol.t[i], d: Math.max(1e-12, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])), x1: a[0], x2: b[0] }) }
    return rows
  }, [sol, stride])
  // оценка λ по наклону log d на участке экспоненциального роста
  const lam = useMemo(() => {
    const pts = dist.filter((r) => r.d > p.eps * 10 && r.d < 1)
    if (pts.length < 5) return NaN
    const xs = pts.map((r) => r.t), ys = pts.map((r) => Math.log(r.d))
    const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length
    let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2 })
    return sxy / sxx
  }, [dist, p.eps])
  const lamB = useMemo(() => lyapunovBenettin(p), [p.sigma, p.rho, p.beta])
  const tSep = dist.find((r) => r.d > 1)?.t
  const cur = Math.min(pb.idx, sol.t.length - 1)
  const curRow = Math.floor(cur / stride)
  const eqZ = p.rho - 1, eqXY = Math.sqrt(Math.max(0, p.beta * (p.rho - 1)))
  return (
    <>
      <Panel><PlaybackBar pb={pb} n={sol.t.length} label={`t = ${sol.t[cur].toFixed(2)}`} /></Panel>
      <StatsCard items={[
        { label: 'Расстояние сейчас', value: fmt(dist[Math.min(curRow, dist.length - 1)]?.d, 4), tone: 'accent' },
        { label: 'Начальный сдвиг ε', value: fmt(p.eps, 3) },
        { label: 'Разошлись (d > 1) при t', value: tSep !== undefined ? fmt(tSep, 3) : 'не разошлись' },
        { label: 'λ₁ (метод Бенеттина)', value: fmt(lamB, 3), hint: `классика ≈ 0.906; наклон ln d здесь: ${fmt(lam, 2)}` },
        { label: 'Равновесия C±', value: `(±${fmt(eqXY, 3)}, ±${fmt(eqXY, 3)}, ${fmt(eqZ, 3)})` },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title="Аттрактор в 3D" actions={<span className="text-[13px] text-fg-3">тяните мышью для вращения</span>}>
          <div className="mb-1"><Legend items={[{ label: `траектория A: (${p.x0}, ${p.y0}, ${p.z0})`, color: 'var(--s1)' }, { label: `траектория B: x₀ + ${p.eps}`, color: 'var(--s2)' }]} /></div>
          <Lorenz3D a={sol.a} b={sol.b} idx={cur} />
        </Panel>
        <div className="space-y-4">
          <Panel title="Эффект бабочки: расстояние между A и B (лог. шкала)" actions={<CsvButton rows={() => dist} />}>
            <LineChartBox data={dist} x="t" logY height={190} series={[{ key: 'd', name: '|A − B|', width: 1.5 }]} refX={[{ v: sol.t[cur], color: 'var(--fg-3)' }]} yDomain={[Math.min(p.eps / 2, 1e-6), 100]} />
          </Panel>
          <Panel title="x(t) обеих траекторий">
            <LineChartBox data={dist} x="t" height={170} series={[{ key: 'x1', name: 'A', width: 1.3 }, { key: 'x2', name: 'B', width: 1.3 }]} refX={[{ v: sol.t[cur], color: 'var(--fg-3)' }]} />
          </Panel>
        </div>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'lorenz',
  name: 'Аттрактор Лоренца',
  category: 'dynamics',
  type: 'dynamic',
  View,
  order: 2,
  summary: 'Три уравнения конвекции — и «странный аттрактор». Две траектории с почти одинаковым стартом расходятся: эффект бабочки.',
  paramsSchema: [
    { key: 'sigma', label: 'σ — число Прандтля', kind: 'number', min: 0.1, max: 30, step: 0.1, default: 10 },
    { key: 'rho', label: 'ρ — число Рэлея', kind: 'number', min: 0.1, max: 60, step: 0.1, default: 28 },
    { key: 'beta', label: 'β', kind: 'number', min: 0.1, max: 6, step: 0.01, default: 8 / 3 },
    { key: 'eps', label: 'ε — сдвиг второй траектории', kind: 'number', min: 1e-9, max: 0.1, default: 1e-5, log: true },
    { key: 'T', label: 'Время T', kind: 'number', min: 5, max: 80, step: 1, default: 40 },
    { key: 'x0', label: 'x₀', kind: 'number', min: -20, max: 20, step: 0.1, default: 1 },
    { key: 'y0', label: 'y₀', kind: 'number', min: -20, max: 20, step: 0.1, default: 1 },
    { key: 'z0', label: 'z₀', kind: 'number', min: 0, max: 50, step: 0.1, default: 1 },
  ],
  presets: [
    { name: 'Хаос (классика)', params: { sigma: 10, rho: 28, beta: 8 / 3, eps: 1e-5, T: 40 } },
    { name: 'Устойчивость (ρ = 14)', params: { sigma: 10, rho: 14, beta: 8 / 3, eps: 1e-5, T: 30 }, note: 'Траектории сходятся к равновесию C± и не расходятся' },
    { name: 'Цикл (ρ = 99.96)', params: { sigma: 10, rho: 99.96, beta: 8 / 3, eps: 1e-5, T: 20 }, note: 'Периодическая орбита в окне регулярности' },
  ],
  explanation: {
    what: 'Эдвард Лоренц (1963) упростил уравнения конвекции воздуха до трёх ОДУ и обнаружил, что решение чувствительно к начальным условиям: ошибка в шестом знаке через пару недель модельного времени делает прогноз бесполезным. Траектория никогда не повторяется, но и не уходит на бесконечность — живёт на фрактальном «странном аттракторе» в форме крыльев бабочки.\n\nДве траектории стартуют на расстоянии $\\varepsilon$; расстояние растёт как $\\varepsilon e^{\\lambda t}$, где $\\lambda \\approx 0.906$ — старший показатель Ляпунова.',
    formulas: [
      { tex: '\\dot x = \\sigma(y-x),\\quad \\dot y = x(\\rho - z) - y,\\quad \\dot z = xy - \\beta z' },
      { tex: 'C_\\pm = \\left(\\pm\\sqrt{\\beta(\\rho-1)},\\; \\pm\\sqrt{\\beta(\\rho-1)},\\; \\rho-1\\right)', caption: 'Неустойчивые равновесия в центрах «крыльев»' },
      { tex: '\\|\\delta(t)\\| \\approx \\|\\delta_0\\|\\,e^{\\lambda_1 t},\\qquad t_{\\text{прогноза}} \\sim \\frac{1}{\\lambda_1}\\ln\\frac{\\Delta}{\\varepsilon}' },
    ],
    watch: 'На логарифмическом графике расстояния видна прямая линия (экспоненциальный рост), затем насыщение на размере аттрактора. Уменьшите ε в 1000 раз — момент расхождения сдвинется всего на $\\ln(1000)/0.9 \\approx 7.6$ единиц времени: точность измерений даёт лишь логарифмический выигрыш в горизонте прогноза. При ρ = 14 хаоса нет — траектории сходятся.',
    applications: 'Пределы предсказуемости погоды (ансамблевые прогнозы), конвекция в атмосфере и мантии, лазеры, химические реакции, хаотические генераторы и шифрование, общий урок для любых нелинейных моделей.',
  },
  preview(ctx, w, h, color, fg) {
    const s = lorenz({ sigma: 10, rho: 28, beta: 8 / 3, eps: 1e-5, T: 25, x0: 1, y0: 1, z0: 1 })
    ctx.lineWidth = 0.8
    for (const [tr, c] of [[s.a, color], [s.b, fg]] as const) {
      ctx.strokeStyle = c; ctx.globalAlpha = 0.7; ctx.beginPath()
      tr.forEach((q, i) => { const X = w / 2 + q[0] * 3.2, Y = h - 4 - q[2] * 1.7; i % 2 === 0 && (i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y)) })
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  },
})
