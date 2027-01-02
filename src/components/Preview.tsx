import { useEffect, useRef } from 'react'
import { usePalette, useTheme } from '../hooks/useTheme'
import { TYPE_LABEL, categoryById } from '../models/categories'
import type { ModelDef } from '../models/types'

/** Миниатюра модели на canvas: рисует сама модель, цвет берёт у категории. */
export function Preview({ model, className = 'h-28' }: { model: ModelDef<any>; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), theme = useTheme(), pal = usePalette()
  useEffect(() => {
    const c = ref.current; if (!c) return
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w || !h) return
      c.width = w * d; c.height = h * d; const ctx = c.getContext('2d')!; ctx.setTransform(d, 0, 0, d, 0, 0)
      const color = getComputedStyle(document.documentElement).getPropertyValue(categoryById[model.category].color.slice(4, -1)).trim()
      try { model.preview?.(ctx, w, h, color, pal.fg3) } catch { /* без миниатюры карточка остаётся понятной */ }
    }
    const ro = new ResizeObserver(draw); ro.observe(c); return () => ro.disconnect()
  }, [model, theme, pal])
  return <canvas ref={ref} aria-hidden className={'block w-full ' + className} />
}

export function ModelCard({ m, big }: { m: ModelDef<any>; big?: boolean }) {
  const c = categoryById[m.category]
  return (
    <a href={'#/m/' + m.id} className="card mcard" style={{ '--c': c.color } as React.CSSProperties}>
      <div className="mcard-art"><Preview model={m} className={big ? 'h-40' : 'h-28'} /></div>
      <div className="px-4 pb-4 pt-3.5">
        <h3 className={big ? 'text-[19px] leading-tight' : 'text-[15.5px] leading-snug'}>{m.name}</h3>
        <p className={'mt-1.5 line-clamp-2 leading-snug text-fg-2 ' + (big ? 'text-[14px]' : 'text-[13.5px]')}>{m.summary}</p>
        {!big && <p className="mt-3 flex items-center gap-2 text-[13px] text-fg-3"><i className="h-2 w-2 flex-none rounded-[3px]" style={{ background: c.color }} />{c.name}, {TYPE_LABEL[m.type]}</p>}
      </div>
    </a>
  )
}
