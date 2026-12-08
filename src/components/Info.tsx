import katex from 'katex'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ParamDetails } from '../models/types'

const MACROS = { '\\hl': '\\textcolor{orange}{\\boldsymbol{#1}}' }
function TexHl({ tex }: { tex: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: true, throwOnError: false, strict: false, macros: { ...MACROS } }), [tex])
  return <div className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />
}

/** Кнопка ⓘ «Подробнее»: поповер с объяснением параметра простыми словами. */
export function InfoButton({ title, d }: { title: string; d?: ParamDetails }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect(), W = Math.min(380, window.innerWidth - 16)
    const left = Math.max(8, Math.min(window.innerWidth - W - 8, r.left - 12))
    const h = pop.current?.offsetHeight ?? 320
    const top = r.bottom + 6 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6
    setPos({ left, top })
  }, [open])
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false) }
    const off = (e: Event) => { if (e.type === 'scroll' && pop.current?.contains(e.target as Node)) return; setOpen(false) } // прокрутка внутри подсказки не закрывает её (телефон)
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', close); window.addEventListener('scroll', off, true); window.addEventListener('resize', off)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); window.removeEventListener('scroll', off, true); window.removeEventListener('resize', off) }
  }, [open])
  if (!d) return null
  const Row = ({ k, v }: { k: string; v: string }) => <div><div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">{k}</div><div className="text-[12.5px] leading-snug text-fg-2">{v}</div></div>
  return (
    <>
      <button ref={btn} type="button" aria-label={'Подробнее: ' + title} title="Подробнее" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v) }}
        className={'touch-hit inline-flex h-[15px] w-[15px] flex-none cursor-pointer items-center justify-center rounded-full border align-middle text-[9.5px] font-semibold leading-none ' + (open ? 'border-accent bg-accent text-white' : 'border-fg-3/60 text-fg-3 hover:border-accent hover:text-accent')}>i</button>
      {open && createPortal(
        <div ref={pop} role="dialog" aria-label={title} style={{ left: pos.left, top: pos.top, width: Math.min(380, window.innerWidth - 16) }}
          className="fixed z-[100] max-h-[70vh] space-y-2.5 overflow-y-auto rounded-[6px] border border-line bg-[var(--surface-solid)] p-3.5 shadow-2xl shadow-black/40">
          <div className="flex items-start justify-between gap-3"><div className="text-[13px] font-semibold text-fg">{title}</div>
            <button type="button" onClick={() => setOpen(false)} className="touch-hit -mr-1 cursor-pointer px-1 text-[18px] leading-none text-fg-3 hover:text-fg" aria-label="Закрыть">×</button></div>
          <div className="text-[13px] leading-snug text-fg">{d.simple}</div>
          <div className="grid grid-cols-2 gap-2.5"><Row k="↑ Если увеличить" v={d.increase} /><Row k="↓ Если уменьшить" v={d.decrease} /></div>
          <Row k="Нормальный диапазон" v={d.range} />
          <Row k="Пример" v={d.example} />
          {d.formula && <div className="rounded-[4px] border border-line bg-surface-2 px-2 py-1"><div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Где в формуле</div><TexHl tex={d.formula} /></div>}
        </div>, document.body)}
    </>
  )
}
