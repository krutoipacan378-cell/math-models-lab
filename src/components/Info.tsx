import katex from 'katex'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ParamDetails } from '../models/types'

const MACROS = { '\\hl': '\\htmlClass{tex-hl}{\\boldsymbol{#1}}' }
function TexHl({ tex }: { tex: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: true, throwOnError: false, strict: false, trust: (c) => c.command === '\\htmlClass', macros: { ...MACROS } }), [tex])
  return <div className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />
}

/** Кнопка со значком и карточка-подсказка: закрывается по Esc, нажатию мимо и прокрутке, не выходит за край экрана. */
export function InfoPop({ title, aria, hint, metric, className = '', children }: { title: string; aria: string; hint: string; metric?: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect(), W = Math.min(380, window.innerWidth - 16)
    const left = Math.max(8, Math.min(window.innerWidth - W - 8, r.left - 12))
    const h = pop.current?.offsetHeight ?? 320
    const top = r.bottom + 8 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 8) : r.bottom + 8
    setPos({ left, top })
  }, [open])
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } return }
      if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false)
    }
    const off = (e: Event) => { if (e.type === 'scroll' && pop.current?.contains(e.target as Node)) return; setOpen(false) } // прокрутка внутри подсказки не закрывает её (телефон)
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', close); window.addEventListener('scroll', off, true); window.addEventListener('resize', off)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); window.removeEventListener('scroll', off, true); window.removeEventListener('resize', off) }
  }, [open])
  return (
    <>
      <button ref={btn} type="button" aria-label={aria} title={hint} aria-expanded={open} data-metric={metric} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v) }}
        className={'touch-hit ibtn ' + className}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden><circle cx="8" cy="8" r="6.3" /><path d="M8 7.4v3.3" strokeWidth="1.6" /><circle cx="8" cy="5.1" r="0.95" fill="currentColor" stroke="none" /></svg>
      </button>
      {open && createPortal(
        <div ref={pop} role="dialog" aria-label={title} className="ipop" style={{ left: pos.left, top: pos.top, width: Math.min(380, window.innerWidth - 16) }}>
          <div className="ipop-h"><span>{title}</span>
            <button type="button" onClick={() => setOpen(false)} className="touch-hit" aria-label="Закрыть"><svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden><path d="m3 3 8 8M11 3l-8 8" /></svg></button></div>
          {children}
        </div>, document.body)}
    </>
  )
}
export const PopRow = ({ k, v, plate }: { k: string; v: ReactNode; plate?: boolean }) => <div className={plate ? 'ipop-plate' : undefined}><div className="ipop-k">{k}</div><div className="ipop-v">{v}</div></div>

/** Кнопка «Подробнее»: поповер с объяснением параметра простыми словами. */
export function InfoButton({ title, d }: { title: string; d?: ParamDetails }) {
  if (!d) return null
  return (
    <InfoPop title={title} aria={'Подробнее: ' + title} hint="Подробнее">
      <p className="text-[14px] leading-relaxed text-fg">{d.simple}</p>
      <div className="grid grid-cols-2 gap-2"><PopRow plate k="Если увеличить" v={d.increase} /><PopRow plate k="Если уменьшить" v={d.decrease} /></div>
      <PopRow k="Нормальный диапазон" v={d.range} />
      <PopRow k="Пример" v={d.example} />
      {d.formula && <div className="ipop-plate"><div className="ipop-k">Где в формуле</div><TexHl tex={d.formula} /></div>}
    </InfoPop>
  )
}
