import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, LabelList, Tooltip, XAxis, YAxis } from 'recharts'
import { fmt } from '../lib/format'
import { Legend } from './ui'

export const seriesColor = (i: number) => `var(--s${(i % 8) + 1})`
/** Штрих закреплён за цветом серии (--dash-N в tokens.css): различать линии помогает не только оттенок. */
const DASH: Record<string, string> = { 'var(--s4)': '8 4', 'var(--s5)': '2 3', 'var(--s6)': '10 3 2 3', 'var(--s7)': '5 3', 'var(--s8)': '14 4' }
export const dashOf = (color: string) => DASH[color]

const axisProps = { stroke: 'var(--line)', tick: { fill: 'var(--fg-3)', fontSize: 13 }, tickLine: false } as const

function TooltipBox({ active, payload, label, xLabel, xFmt }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="border-t border-line py-1.5 text-[13px]">
      <div className="num mb-0.5 text-fg-3">{xLabel ? xLabel + ' = ' : ''}{xFmt ? xFmt(label) : typeof label === 'number' ? fmt(label) : label}</div>
      {payload.filter((p: any) => p.value !== undefined && p.value !== null && !String(p.dataKey).startsWith('_')).map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-3 " style={{ background: p.color || p.stroke }} />
          <span className="text-fg-2">{p.name}</span>
          <span className="num ml-auto pl-3 text-fg">{Array.isArray(p.value) ? p.value.map((v: number) => fmt(v)).join(' … ') : fmt(p.value)}</span>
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
  const showLegend = legend ?? series.length > 1
  return (
    <div>
      {showLegend && <div className="mb-1.5"><Legend items={series.map((s, i) => ({ label: s.name, color: s.color ?? seriesColor(i), dash: s.dash }))} /></div>}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 14, bottom: xLabel ? 16 : 2, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey={x} type="number" {...axisProps} domain={xDomain ?? ['dataMin', 'dataMax']} scale={logX ? 'log' : 'auto'} allowDataOverflow minTickGap={xFmt ? 24 : 8} interval="preserveStartEnd"
              tickFormatter={(v) => (xFmt ? xFmt(v) : fmt(v, 3))} label={xLabel ? { value: xLabel, position: 'insideBottom', offset: -10, fill: 'var(--fg-3)', fontSize: 13 } : undefined} />
            <YAxis {...axisProps} width={56} domain={yDomain ?? ['auto', 'auto']} scale={logY ? 'log' : 'auto'} allowDataOverflow tickFormatter={(v) => fmt(v, 3)}
              label={yLabel ? { value: yLabel, angle: -90, position: 'insideLeft', offset: 12, fill: 'var(--fg-3)', fontSize: 13, style: { textAnchor: 'middle' } } : undefined} />
            <Tooltip content={<TooltipBox xLabel={xLabel} xFmt={xFmt} />} cursor={{ stroke: 'var(--fg-3)', strokeDasharray: '3 3' }} isAnimationActive={false} />
            {refArea?.map((r, i) => <ReferenceArea key={i} x1={r.x1} x2={r.x2} fill={r.color ?? 'var(--accent)'} fillOpacity={0.1} strokeOpacity={0} />)}
            {series.map((s, i) => s.area
              ? <Area key={s.key} dataKey={s.key} name={s.name} type={s.step ? 'stepAfter' : 'linear'} stroke={s.color ?? seriesColor(i)} fill={s.color ?? seriesColor(i)} fillOpacity={0.15} strokeWidth={s.width ?? 2} isAnimationActive={false} dot={false} />
              : <Line key={s.key} dataKey={s.key} name={s.name} type={s.step ? 'stepAfter' : 'linear'} stroke={s.color ?? seriesColor(i)} strokeWidth={s.width ?? 2} strokeDasharray={s.dash ? '5 4' : dashOf(s.color ?? seriesColor(i))} dot={s.dot ? { r: 3, strokeWidth: 0, fill: s.color ?? seriesColor(i) } : false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)' }} isAnimationActive={false} connectNulls />)}
            {refX.map((r, i) => <ReferenceLine key={'x' + i} x={r.v} stroke={r.color ?? 'var(--fg-3)'} strokeDasharray={r.dash === false ? undefined : '4 3'} label={r.label ? { value: r.label, position: 'insideTopRight', fill: 'var(--fg-2)', fontSize: 13 } : undefined} />)}
            {refY.map((r, i) => <ReferenceLine key={'y' + i} y={r.v} stroke={r.color ?? 'var(--fg-3)'} strokeDasharray={r.dash === false ? undefined : '4 3'} label={r.label ? { value: r.label, position: 'insideTopLeft', fill: 'var(--fg-2)', fontSize: 13 } : undefined} />)}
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
  const legendItems = [{ label, color: 'var(--model)' }, { label: '95% ДИ', color: 'var(--model)', dash: true }, ...(exact != null ? [{ label: 'точный ответ', color: 'var(--fg)', dash: true }] : [])]
  return (
    <div>
      <div className="mb-1.5"><Legend items={legendItems} /></div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 14, bottom: 16, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="n" type="number" scale="log" domain={['dataMin', 'dataMax']} {...axisProps} ticks={ticks} tickFormatter={(v) => (v >= 1000 ? v / 1000 + 'k' : String(v))}
              label={{ value: 'итерации (лог. шкала)', position: 'insideBottom', offset: -10, fill: 'var(--fg-3)', fontSize: 13 }} />
            <YAxis {...axisProps} width={60} domain={yDomain ?? ['auto', 'auto']} allowDataOverflow tickFormatter={(v) => fmt(v, 3)} />
            <Tooltip content={<TooltipBox xLabel="n" />} isAnimationActive={false} />
            <Area dataKey="_band" stroke="none" fill="var(--model)" fillOpacity={0.15} isAnimationActive={false} />
            <Line dataKey="est" name={label} stroke="var(--model)" strokeWidth={2} dot={false} isAnimationActive={false} />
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
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart margin={{ top: 8, right: 14, bottom: 16, left: 0 }}>
          <CartesianGrid stroke="var(--grid)" />
          <XAxis dataKey={x} type="number" {...axisProps} domain={['auto', 'auto']} tickFormatter={(v) => fmt(v, 3)} label={xLabel ? { value: xLabel, position: 'insideBottom', offset: -10, fill: 'var(--fg-3)', fontSize: 13 } : undefined} />
          <YAxis dataKey={y} type="number" {...axisProps} width={56} domain={['auto', 'auto']} tickFormatter={(v) => fmt(v, 3)} label={yLabel ? { value: yLabel, angle: -90, position: 'insideLeft', offset: 12, fill: 'var(--fg-3)', fontSize: 13, style: { textAnchor: 'middle' } } : undefined} />
          <Tooltip content={<TooltipBox />} isAnimationActive={false} />
          <Scatter data={data} fill={color} fillOpacity={0.5} isAnimationActive={false} shape="circle" />
          {line && <Line data={line} dataKey="y" stroke="var(--s2)" strokeWidth={2} dot={false} isAnimationActive={false} />}
          {highlight && <Scatter data={highlight.map((p) => ({ [x]: p.x, [y]: p.y, label: p.label }))} fill="var(--accent)" stroke="var(--bg)" strokeWidth={1.5} isAnimationActive={false}><LabelList dataKey="label" position="right" fill="var(--fg)" fontSize={13} /></Scatter>}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
