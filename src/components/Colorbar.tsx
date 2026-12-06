import { cmapGradient, type CmapName } from '../lib/colormaps'

/** Цветовая шкала-легенда с подписями значений. value(t) переводит позицию t ∈ [0,1] в значение. */
export function Colorbar({ name, value, fmt, label, ticks = 5 }: { name: CmapName; value: (t: number) => number; fmt: (v: number) => string; label?: string; ticks?: number }) {
  return (
    <div className="flex items-center gap-2 text-[10.5px] text-fg-3">
      {label && <span className="whitespace-nowrap">{label}</span>}
      <div className="min-w-[160px] flex-1">
        <div className="h-2 rounded-[2px]" style={{ background: cmapGradient(name) }} />
        <div className="num mt-0.5 flex justify-between">{Array.from({ length: ticks }, (_, i) => <span key={i}>{fmt(value(i / (ticks - 1)))}</span>)}</div>
      </div>
    </div>
  )
}
