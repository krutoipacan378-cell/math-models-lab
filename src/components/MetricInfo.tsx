import katex from 'katex'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { METRICS, type MetricDoc } from '../details/metrics'

function Tex({ tex }: { tex: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: true, throwOnError: false, strict: false }), [tex])
  return <div className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />
}

/** ⓘ у метрики: «Что это», «Хорошо / плохо», «Как читать на практике». Ключ — из src/details/metrics.ts. */
export function MetricInfo({ k, doc, title }: { k?: string; doc?: MetricDoc; title?: string }) {
  const d = doc ?? (k ? METRICS[k] : undefined)
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect(), W = Math.min(380, window.innerWidth - 16)
    const left = Math.max(8, Math.min(window.innerWidth - W - 8, r.left - 12)), h = pop.current?.offsetHeight ?? 300
    setPos({ left, top: r.bottom + 6 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6 })
  }, [open])
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false) }
    const off = (e: Event) => { if (e.type === 'scroll' && pop.current?.contains(e.target as Node)) return; setOpen(false) } // прокрутка внутри подсказки не закрывает её (телефон)
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', close); window.addEventListener('scroll', off, true); window.addEventListener('resize', off)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); window.removeEventListener('scroll', off, true); window.removeEventListener('resize', off) }
  }, [open])
  if (!d) { if (import.meta.env.DEV && k) console.warn('[MetricInfo] нет описания', k); return null }
  const t = title ?? d.title
  const Row = ({ h, v }: { h: string; v: ReactNode }) => <div><div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">{h}</div><div className="text-[12.5px] leading-snug text-fg-2">{v}</div></div>
  return (
    <>
      <button ref={btn} type="button" aria-label={'Что это: ' + t} title="Что это?" data-metric={k}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v) }}
        className={'touch-hit ml-1 inline-flex h-[14px] w-[14px] flex-none cursor-pointer items-center justify-center rounded-full border align-middle text-[9px] font-semibold normal-case leading-none tracking-normal ' + (open ? 'border-accent bg-accent text-white' : 'border-fg-3/60 text-fg-3 hover:border-accent hover:text-accent')}>i</button>
      {open && createPortal(
        <div ref={pop} role="dialog" aria-label={t} style={{ left: pos.left, top: pos.top, width: Math.min(380, window.innerWidth - 16) }}
          className="fixed z-[100] max-h-[70vh] space-y-2.5 overflow-y-auto rounded-[6px] border border-line bg-[var(--surface-solid)] p-3.5 text-left normal-case tracking-normal shadow-2xl shadow-black/40">
          <div className="flex items-start justify-between gap-3"><div className="text-[13px] font-semibold text-fg">{t}</div>
            <button type="button" onClick={() => setOpen(false)} className="touch-hit -mr-1 cursor-pointer px-1 text-[18px] leading-none text-fg-3 hover:text-fg" aria-label="Закрыть">×</button></div>
          <Row h="Что это" v={<span className="text-fg">{d.what}</span>} />
          <Row h="Хорошо / плохо" v={d.good} />
          <Row h="Как читать на практике" v={d.read} />
          {d.formula && <div className="rounded-[4px] border border-line bg-surface-2 px-2 py-1"><div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-3">Формула</div><Tex tex={d.formula} /></div>}
        </div>, document.body)}
    </>
  )
}

/** Подпись метрики со значком ⓘ. */
export const ML = ({ k, children }: { k: string; children: ReactNode }) => <span className="inline-flex items-center">{children}<MetricInfo k={k} /></span>
