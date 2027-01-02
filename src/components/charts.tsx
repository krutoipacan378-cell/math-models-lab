import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, LabelList, Tooltip, XAxis, YAxis } from 'recharts'
import { useId } from 'react'
import { fmt } from '../lib/format'
import { Marks } from './CanvasCharts'
import { Legend } from './ui'

export const seriesColor = (i: number) => `var(--s${(i % 8) + 1})`
/** Штрих закреплён за цветом серии (--dash-N в tokens.css): различать линии помогает не только оттенок. */
const DASH: Record<string, string> = { 'var(--s4)': '8 4', 'var(--s5)': '2 3', 'var(--s6)': '10 3 2 3', 'var(--s7)': '5 3', 'var(--s8)': '14 4' }
export const dashOf = (color: string) => DASH[color]

const axisProps = { stroke: 'var(--line)', tick: { fill: 'var(--fg-3)', fontSize: 13 }, tickLine: false, tickMargin: 8 } as const
const yAxis = { ...axisProps, axisLine: false, tickMargin: 6 } as const
const cursor = { stroke: 'var(--ctl)', strokeWidth: 1, strokeDasharray: '3 4' }
const activeDot = { r: 4.5, strokeWidth: 2.5, stroke: 'var(--surface)' }
/** Заливка под линией: у линии плотнее, к оси сходит на нет. */
const Fade = ({ id, color, from = 0.26 }: { id: string; color: string; from?: number }) => <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity={from} /><stop offset="1" stopColor={color} stopOpacity={0.02} /></linearGradient>
const useUid = () => 'f' + useId().replace(/\W/g, '')

function TooltipBox({ active, payload, label, xLabel, xFmt }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="tip">
      <div className="tip-h">{xLabel ? xLabel + ' = ' : ''}{xFmt ? xFmt(label) : typeof label === 'number' ? fmt(label) : label}</div>
      {payload.filter((p: any) => p.value !== undefined && p.value !== null && !String(p.dataKey).startsWith('_')).map((p: any) => (
        <div key={p.dataKey} className="tip-r">
          <i style={{ background: p.stroke && p.stroke !== 'none' ? p.stroke : p.color }} />
          <span>{p.name}</span>
          <b>{Array.isArray(p.value) ? p.value.map((v: number) => fmt(v)).join(' … ') : fmt(p.value)}</b>
        </div>
      ))}
    </div>
  )
}

export type Series = { key: string; name: string; color?: string; dash?: boolean; width?: number; area?: boolean; dot?: boolean; step?: boolean }
export type RefLine = { v: number; label?: string; color?: string; dash?: boolean }

/** Универсальный линейный график (Recharts) с ховер-подсказкой, легендой и опорными линиями. */
export function LineChartBox({ data, x, series, height = 260, xLabel, yLabel, xDomain, yDomain, refX = [], refY = [], logX, logY, legend, xFmt, refArea }: {
  data: any[]; x: string; series: Series[]; height?: number; xLabel?: string; yLabel?: string
  xDomain?: [any, any]; yDomain?: [any, any]; refX?: RefLine[]; refY?: RefLine[]; logX?: boolean; logY?: boolean; legend?: boolean; xFmt?: (v: any) => string
  refArea?: { x1: number; x2: number; color?: string }[]
}) {
  const showLegend = legend ?? series.length > 1, uid = useUid()
  // одна главная серия получает заливку под линией; если все значения отрицательны, заливаем до нижнего края
  const solo = series.length === 1 && !series[0].dash && !series[0].dot && !logY
  // логарифмическая ось: деления на степенях десяти, если их хотя бы две
  const xv = logX ? data.map((d) => +d[x]).filter((v) => v > 0) : [], tens = xv.length ? Array.from({ length: 16 }, (_, i) => 10 ** (i - 4)).filter((t) => t >= Math.min(...xv) * 0.999 && t <= Math.max(...xv)) : []
  // подпись опорной линии ставим справа от неё, у правого края слева; соседние подписи уходят строкой ниже
  const xs = data.map((d) => +d[x]).filter(Number.isFinite), at = (v: number) => (logX ? Math.log(v) : v)
  const dx0 = at(typeof xDomain?.[0] === 'number' ? xDomain[0] : Math.min(...xs)), dx1 = at(typeof xDomain?.[1] === 'number' ? xDomain[1] : Math.max(...xs)), used: [number, number, number][] = []
  const tag = (r: RefLine) => {
    if (!r.label || !(dx1 > dx0)) return undefined
    const f = (at(r.v) - dx0) / (dx1 - dx0), w = (r.label.length * 7.6 + 12) / 330, left = f + w > 1, a = left ? f - w : f
    let row = 0; while (used.some(([p, q, k]) => k === row && a < q && a + w > p)) row++
    used.push([a, a + w, row])
    return { value: r.label, position: left ? 'insideTopRight' as const : 'insideTopLeft' as const, dy: row * 17, fill: 'var(--fg)', fontSize: 13 }
  }
  const below = (k: string) => (data.length && data.every((d) => !(d[k] >= 0)) ? 'dataMin' as const : undefined)
  return (
    <div>
      {showLegend && <div className="mb-2.5"><Legend items={series.map((s, i) => ({ label: s.name, color: s.color ?? seriesColor(i), dash: s.dash }))} /></div>}
      {yLabel && <p className="ax-y">{yLabel}</p>}
      <div style={{ height: yLabel ? height - 22 : height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 16, bottom: xLabel ? 20 : 4, left: 0 }}>
            <defs>{series.map((s, i) => <Fade key={s.key} id={uid + i} color={s.color ?? seriesColor(i)} />)}</defs>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey={x} type="number" {...axisProps} domain={xDomain ?? ['dataMin', 'dataMax']} scale={logX ? 'log' : 'auto'} ticks={tens.length > 1 ? tens : undefined} allowDataOverflow minTickGap={xFmt ? 24 : 8} interval="preserveStartEnd"
              tickFormatter={(v) => (xFmt ? xFmt(v) : logX && v >= 1000 ? v / 1000 + 'k' : fmt(v, 3))} label={xLabel ? { value: xLabel, position: 'insideBottom', offset: -14, fill: 'var(--fg-3)', fontSize: 13 } : undefined} />
            <YAxis {...yAxis} width="auto" domain={yDomain ?? ['auto', 'auto']} scale={logY ? 'log' : 'auto'} allowDataOverflow tickFormatter={(v) => fmt(v, 3)} />
            <Tooltip content={<TooltipBox xLabel={xLabel} xFmt={xFmt} />} cursor={cursor} isAnimationActive={false} />
            {refArea?.map((r, i) => <ReferenceArea key={i} x1={r.x1} x2={r.x2} fill={r.color ?? 'var(--accent)'} fillOpacity={0.1} strokeOpacity={0} />)}
            {series.map((s, i) => s.area || solo
              ? <Area key={s.key} dataKey={s.key} name={s.name} type={s.step ? 'stepAfter' : 'linear'} stroke={s.color ?? seriesColor(i)} fill={`url(#${uid + i})`} fillOpacity={1} baseValue={below(s.key)} strokeWidth={s.width ?? 2} isAnimationActive={false} dot={false} activeDot={activeDot} connectNulls={!s.area} />
              : <Line key={s.key} dataKey={s.key} name={s.name} type={s.step ? 'stepAfter' : 'linear'} stroke={s.color ?? seriesColor(i)} strokeWidth={s.width ?? 2} strokeDasharray={s.dash ? '5 4' : dashOf(s.color ?? seriesColor(i))} dot={s.dot ? { r: 3, strokeWidth: 0, fill: s.color ?? seriesColor(i) } : false} activeDot={activeDot} strokeLinecap="round" isAnimationActive={false} connectNulls />)}
            {refX.map((r, i) => <ReferenceLine key={'x' + i} x={r.v} stroke={r.color ?? 'var(--fg-3)'} strokeDasharray={r.dash === false ? undefined : '4 4'} label={tag(r)} />)}
            {refY.map((r, i) => <ReferenceLine key={'y' + i} y={r.v} stroke={r.color ?? 'var(--fg-3)'} strokeDasharray={r.dash === false ? undefined : '4 4'} label={r.label ? { value: r.label, position: 'insideTopLeft', fill: 'var(--fg)', fontSize: 13 } : undefined} />)}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

export type ConvPoint = { n: number; est: number; lo: number; hi: number }
/** График сходимости оценки: линия оценки, коридор 95% ДИ и линия точного ответа. */
export function ConvergenceChart({ history, exact, height = 240, label = 'оценка', yDomain }: { history: ConvPoint[]; exact?: number | null; height?: number; label?: string; yDomain?: [any, any] }) {
  const data = history.map((h) => ({ n: h.n, est: h.est, _band: [h.lo, h.hi] as [number, number] }))
  const maxN = history.length ? history[history.length - 1].n : 10
  const ticks: number[] = []
  for (let t = 10; t <= maxN; t *= 10) ticks.push(t)
  return (
    <div>
      <Marks items={[{ label, color: 'var(--model)' }, { label: '95% ДИ', color: 'var(--model)', kind: 'band' }, ...(exact != null ? [{ label: 'точный ответ', color: 'var(--fg)', kind: 'dash' as const }] : [])]} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 16, bottom: 20, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="n" type="number" scale="log" domain={['dataMin', 'dataMax']} {...axisProps} ticks={ticks} tickFormatter={(v) => (v >= 1000 ? v / 1000 + 'k' : String(v))}
              label={{ value: 'итерации (лог. шкала)', position: 'insideBottom', offset: -14, fill: 'var(--fg-3)', fontSize: 13 }} />
            <YAxis {...yAxis} width="auto" domain={yDomain ?? ['auto', 'auto']} allowDataOverflow tickFormatter={(v) => fmt(v, 3)} />
            <Tooltip content={<TooltipBox xLabel="n" />} cursor={cursor} isAnimationActive={false} />
            <Area dataKey="_band" stroke="none" fill="var(--model)" fillOpacity={0.16} activeDot={false} isAnimationActive={false} />
            <Line dataKey="est" name={label} stroke="var(--model)" strokeWidth={2} dot={false} activeDot={activeDot} strokeLinecap="round" isAnimationActive={false} />
            {exact != null && <ReferenceLine y={exact} stroke="var(--fg)" strokeDasharray="5 4" strokeWidth={1.5} label={{ value: fmt(exact, 5), position: 'insideTopRight', fill: 'var(--fg-2)', fontSize: 13 }} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/** Точечный график (Recharts). */
export function ScatterBox({ data, x, y, height = 260, xLabel, yLabel, color = 'var(--s1)', highlight, line }: {
  data: any[]; x: string; y: string; height?: number; xLabel?: string; yLabel?: string; color?: string; highlight?: { x: number; y: number; label?: string }[]; line?: { x: number; y: number }[]
}) {
  return (
    <div>
      {yLabel && <p className="ax-y">{yLabel}</p>}
      <div style={{ height: yLabel ? height - 22 : height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart margin={{ top: 10, right: 16, bottom: 20, left: 0 }}>
          <CartesianGrid stroke="var(--grid)" />
          <XAxis dataKey={x} type="number" {...axisProps} domain={['auto', 'auto']} tickFormatter={(v) => fmt(v, 3)} label={xLabel ? { value: xLabel, position: 'insideBottom', offset: -14, fill: 'var(--fg-3)', fontSize: 13 } : undefined} />
          <YAxis dataKey={y} type="number" {...yAxis} width="auto" domain={['auto', 'auto']} tickFormatter={(v) => fmt(v, 3)} />
          <Tooltip content={<TooltipBox />} cursor={cursor} isAnimationActive={false} />
          <Scatter data={data} fill={color} fillOpacity={0.5} isAnimationActive={false} shape="circle" />
          {line && <Line data={line} dataKey="y" stroke="var(--s2)" strokeWidth={2} dot={false} isAnimationActive={false} />}
          {highlight && <Scatter data={highlight.map((p) => ({ [x]: p.x, [y]: p.y, label: p.label }))} fill="var(--accent)" stroke="var(--bg)" strokeWidth={1.5} isAnimationActive={false}><LabelList dataKey="label" position="right" fill="var(--fg)" fontSize={13} /></Scatter>}
        </ComposedChart>
      </ResponsiveContainer>
      </div>
    </div>
  )
}
